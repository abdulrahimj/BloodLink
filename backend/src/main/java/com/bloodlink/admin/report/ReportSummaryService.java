package com.bloodlink.admin.report;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.YearMonth;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.bloodlink.admin.dto.DashboardStockAlertsResponse;
import com.bloodlink.admin.dto.DashboardStockResponse;
import com.bloodlink.admin.report.dto.ReportDtos.CountRow;
import com.bloodlink.admin.report.dto.ReportDtos.DonationReport;
import com.bloodlink.admin.report.dto.ReportDtos.DonorReport;
import com.bloodlink.admin.report.dto.ReportDtos.MonthRow;
import com.bloodlink.admin.report.dto.ReportDtos.RequestReport;
import com.bloodlink.admin.report.dto.ReportDtos.StockBankRow;
import com.bloodlink.admin.report.dto.ReportDtos.StockGroupRow;
import com.bloodlink.admin.report.dto.ReportDtos.StockReport;
import com.bloodlink.admin.report.dto.ReportDtos.WriteOffReport;
import com.bloodlink.domain.Donor;
import com.bloodlink.domain.enums.BloodType;
import com.bloodlink.domain.enums.RequestStatus;
import com.bloodlink.domain.enums.StockStatus;
import com.bloodlink.domain.enums.UrgencyLevel;
import com.bloodlink.repository.BatchWriteOffRepository;
import com.bloodlink.repository.BloodBankRepository;
import com.bloodlink.repository.BloodInventoryBatchRepository;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.BloodTypeCount;
import com.bloodlink.repository.DonationRepository;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.stock.StockPolicy;

/**
 * The four citywide sections of the Admin Reports page (Business Rule 23), every figure from an aggregate query.
 * Java only zero-fills gaps and applies the existing stock, expiry and eligibility rules; nothing identifies a donor.
 */
@Service
public class ReportSummaryService {

    private final BloodInventoryBatchRepository batchRepository;
    private final BloodBankRepository bloodBankRepository;
    private final BloodRequestRepository requestRepository;
    private final BloodRequestContributionRepository contributionRepository;
    private final DonationRepository donationRepository;
    private final DonorRepository donorRepository;
    private final StockPolicy stockPolicy;
    private final ReportInsightQueries insights;
    private final BatchWriteOffRepository writeOffRepository;

    ReportSummaryService(
        BloodInventoryBatchRepository batchRepository,
        BloodBankRepository bloodBankRepository,
        BloodRequestRepository requestRepository,
        BloodRequestContributionRepository contributionRepository,
        DonationRepository donationRepository,
        DonorRepository donorRepository,
        StockPolicy stockPolicy,
        ReportInsightQueries insights,
        BatchWriteOffRepository writeOffRepository
    ) {
        this.batchRepository = batchRepository;
        this.bloodBankRepository = bloodBankRepository;
        this.requestRepository = requestRepository;
        this.contributionRepository = contributionRepository;
        this.donationRepository = donationRepository;
        this.donorRepository = donorRepository;
        this.stockPolicy = stockPolicy;
        this.insights = insights;
        this.writeOffRepository = writeOffRepository;
    }

    /**
     * Section 1: usable stock across every bank as of today (Business Rules 23, 24); expired units reported separately.
     * Group totals and each bank's Critical/Low counts use Business Rule 3's thresholds; a group with no stock is Critical.
     */
    /** The date the stock section is reported as of: today in UTC, from StockPolicy's
     *  clock, the same "today" every Inventory screen judges expiry by. */
    public LocalDate stockDate() {
        return stockPolicy.today();
    }

    @Transactional(readOnly = true)
    public StockReport stock(LocalDate today) {
        List<StockGroupRow> groups = stockGroups(today);
        long totalUnits = groups.stream().mapToLong(StockGroupRow::units).sum();

        // Usable units per (bank, group), summed in the database; at most 8 per bank.
        Map<UUID, Map<BloodType, Long>> unitsByBank = batchRepository.sumUsableUnitsByBankAndBloodType(today).stream()
            .collect(Collectors.groupingBy(BloodInventoryBatchRepository.BankGroupUnits::getBankId,
                Collectors.toMap(BloodInventoryBatchRepository.BankGroupUnits::getBloodType,
                    BloodInventoryBatchRepository.BankGroupUnits::getUsableUnits)));

        // Every bank is listed, a bank with no stock at all as eight Critical groups.
        List<StockBankRow> banks = bloodBankRepository.findAllByOrderByNameAsc().stream()
            .map(bank -> {
                Map<BloodType, Long> groupUnits = unitsByBank.getOrDefault(bank.getId(), Map.of());
                long bankTotal = 0;
                int critical = 0;
                int low = 0;
                List<StockGroupRow> bankGroups = new ArrayList<>(BloodType.values().length);
                for (BloodType type : BloodType.values()) {
                    long units = groupUnits.getOrDefault(type, 0L);
                    bankTotal += units;
                    StockStatus status = StockStatus.fromUnits((int) units);
                    bankGroups.add(new StockGroupRow(type.getLabel(), units, status));
                    if (status == StockStatus.CRITICAL) {
                        critical++;
                    } else if (status == StockStatus.LOW) {
                        low++;
                    }
                }
                return new StockBankRow(bank.getName(), bankTotal, critical, low, List.copyOf(bankGroups));
            })
            .toList();

        return new StockReport(
            totalUnits,
            batchRepository.sumUsableUnitsExpiringOnOrBefore(today, StockPolicy.expiringSoonCutoff(today)),
            batchRepository.sumExpiredUnits(today),
            StockPolicy.EXPIRING_SOON_WINDOW_DAYS,
            groups,
            banks
        );
    }

    /** Shares the Reports stock query and zero-fill so dashboard totals cannot diverge. */
    @Transactional(readOnly = true)
    public DashboardStockResponse dashboardStock(LocalDate today) {
        List<StockGroupRow> groups = stockGroups(today);
        List<DashboardStockResponse.Group> dashboardGroups = groups.stream()
            .map(group -> new DashboardStockResponse.Group(
                group.bloodType(), group.units(), dashboardStatus(group.status())))
            .toList();
        return new DashboardStockResponse(
            groups.stream().mapToLong(StockGroupRow::units).sum(),
            (int) groups.stream().filter(group -> group.status() == StockStatus.CRITICAL).count(),
            (int) groups.stream().filter(group -> group.status() == StockStatus.LOW).count(),
            (int) groups.stream().filter(group -> group.status() == StockStatus.SUFFICIENT).count(),
            StockStatus.CRITICAL_BELOW,
            StockStatus.LOW_BELOW,
            dashboardGroups
        );
    }

    /** Builds dashboard alerts from the same batch, expiry-window and status rules used by Admin Reports. */
    @Transactional(readOnly = true)
    public DashboardStockAlertsResponse dashboardStockAlerts(LocalDate today) {
        List<StockGroupRow> critical = stockGroups(today).stream()
            .filter(group -> group.status() == StockStatus.CRITICAL)
            .toList();
        var expiringSoon = batchRepository.summariseExpiringSoon(today, StockPolicy.expiringSoonCutoff(today));
        var expired = batchRepository.summariseExpired(today);
        // Units written off this UTC calendar month and the one before, by written_off_at (Business Rule 24's ledger).
        Instant thisMonth = today.withDayOfMonth(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant lastMonth = today.withDayOfMonth(1).minusMonths(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        Instant nextMonth = today.withDayOfMonth(1).plusMonths(1).atStartOfDay(ZoneOffset.UTC).toInstant();
        var writtenOff = writeOffRepository.summariseBetween(thisMonth, nextMonth);
        var writtenOffBefore = writeOffRepository.summariseBetween(lastMonth, thisMonth);

        return new DashboardStockAlertsResponse(
            new DashboardStockAlertsResponse.ExpiringSoon(
                expiringSoon.getUnits(), expiringSoon.getBatches(), expiringSoon.getBloodBanks(),
                StockPolicy.EXPIRING_SOON_WINDOW_DAYS),
            new DashboardStockAlertsResponse.BatchTotals(
                expired.getUnits(), expired.getBatches(), expired.getBloodBanks()),
            new DashboardStockAlertsResponse.CriticalGroups(
                critical.size(),
                critical.stream().map(StockGroupRow::bloodType).toList(),
                critical.stream().mapToLong(StockGroupRow::units).sum(),
                StockStatus.CRITICAL_BELOW),
            new DashboardStockAlertsResponse.WrittenOff(
                writtenOff.getUnits(), writtenOff.getEntries(), writtenOff.getBloodBanks(), writtenOffBefore.getUnits())
        );
    }

    /** Queries usable batches once and supplies all eight groups with shared status rules. */
    private List<StockGroupRow> stockGroups(LocalDate today) {
        Map<BloodType, Long> unitsByGroup = byBloodType(batchRepository.sumUsableUnitsByBloodType(today));
        return Arrays.stream(BloodType.values())
            .map(type -> {
                long units = unitsByGroup.getOrDefault(type, 0L);
                return new StockGroupRow(type.getLabel(), units, StockStatus.fromUnits((int) units));
            })
            .toList();
    }

    private static String dashboardStatus(StockStatus status) {
        return status == StockStatus.SUFFICIENT ? "HEALTHY" : status.name();
    }

    /**
     * Section 2: requests raised within the range; fulfilment rate = fulfilled / (fulfilled + rejected), null (shown as
     * "No data") when nothing has been decided. Cancelled counts as raised, not decided: the banks never answered it.
     */
    @Transactional(readOnly = true)
    public RequestReport requests(ReportRange range) {
        Map<RequestStatus, Long> byStatus = requestRepository
            .countByStatusCreatedBetween(range.startInstant(), range.endInstantExclusive()).stream()
            .collect(Collectors.toMap(BloodRequestRepository.StatusCount::getStatus,
                BloodRequestRepository.StatusCount::getTotal));
        Map<UrgencyLevel, Long> byUrgency = requestRepository
            .countByUrgencyCreatedBetween(range.startInstant(), range.endInstantExclusive()).stream()
            .collect(Collectors.toMap(BloodRequestRepository.UrgencyCount::getUrgency,
                BloodRequestRepository.UrgencyCount::getTotal));

        long fulfilled = byStatus.getOrDefault(RequestStatus.FULFILLED, 0L);
        long decided = fulfilled + byStatus.getOrDefault(RequestStatus.REJECTED, 0L);
        ReportInsightQueries.RequestInsights extra = insights.requests(null, range);

        return new RequestReport(
            range.from(),
            range.to(),
            byStatus.values().stream().mapToLong(Long::longValue).sum(),
            zeroFilled(RequestStatus.values(), RequestStatus::name, byStatus),
            decided,
            fulfilmentRate(fulfilled, decided),
            requestRepository.countFilledByMoreThanOneBankCreatedBetween(range.startInstant(), range.endInstantExclusive()),
            bloodTypeRows(contributionRepository.sumUnitsByBloodTypeInRange(
                range.startInstant(), range.endInstantExclusive()), false),
            zeroFilled(UrgencyLevel.values(), UrgencyLevel::name, byUrgency),
            extra.medianHoursToFill(),
            extra.urgency(),
            extra.byMonth(),
            extra.demandByBloodType(),
            extra.byHospital(),
            extra.unitsByBank()
        );
    }

    /** Fulfilled as a share of decided, or null when nothing was decided. */
    static Double fulfilmentRate(long fulfilled, long decided) {
        return decided == 0 ? null : (double) fulfilled / decided;
    }

    /**
     * Section 3 — donations recorded within the range: per month (every month in the
     * range, zero-filled), per blood bank (every bank) and per tested blood group.
     */
    @Transactional(readOnly = true)
    public DonationReport donations(ReportRange range) {
        Map<YearMonth, Long> perMonth = donationRepository.countMonthlyBetween(range.from(), range.to()).stream()
            .collect(Collectors.toMap(row -> YearMonth.from(row.getBucket()), DonationRepository.MonthlyDonationCount::getTotal));

        List<MonthRow> months = range.months().stream()
            .map(month -> new MonthRow(
                month.toString(),
                month.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + " " + month.getYear(),
                perMonth.getOrDefault(month, 0L)))
            .toList();

        List<CountRow> perBank = donationRepository.countPerBankBetween(range.from(), range.to()).stream()
            .map(row -> new CountRow(row.getLabel(), row.getTotal()))
            .toList();

        ReportInsightQueries.DonationInsights extra = insights.donations(null, range);
        return new DonationReport(
            range.from(),
            range.to(),
            months.stream().mapToLong(MonthRow::count).sum(),
            months,
            perBank,
            bloodTypeRows(donationRepository.countPerBloodTypeBetween(range.from(), range.to()), false),
            extra.firstTimeDonations(),
            extra.uniqueDonors(),
            extra.firstTimeByMonth(),
            insights.appeals(null, range)
        );
    }

    /** Section 5: units written off at every bank in the range, every bank listed by name. */
    @Transactional(readOnly = true)
    public WriteOffReport writeOffs(ReportRange range) {
        List<String> banks = bloodBankRepository.findAllByOrderByNameAsc().stream().map(bank -> bank.getName()).toList();
        return insights.writeOffs(null, banks, range);
    }

    /**
     * Section 4: registered donors and how many are eligible today (Donor.eligibilityCutoff);
     * everyone else is in the 90-day recovery period.
     */
    @Transactional(readOnly = true)
    public DonorReport donors(LocalDate today) {
        long total = donorRepository.count();
        LocalDate cutoff = Donor.eligibilityCutoff(today);
        long eligible = donorRepository.countEligibleBefore(cutoff);
        return new DonorReport(total, eligible, total - eligible, bloodTypeRows(donorRepository.countByBloodType(), true),
            bloodTypeRows(donorRepository.countEligibleByBloodType(cutoff), true));
    }

    // ---------- filling the gaps an aggregate leaves ----------

    private static Map<BloodType, Long> byBloodType(List<BloodTypeCount> rows) {
        return rows.stream()
            .filter(row -> row.getBloodType() != null)
            .collect(Collectors.toMap(BloodTypeCount::getBloodType, BloodTypeCount::getTotal));
    }

    /** All eight groups in their usual order, zero where absent; plus "Unknown" for
     *  donors who have not been typed yet, when {@code withUnknown}. */
    static List<CountRow> bloodTypeRows(List<BloodTypeCount> rows, boolean withUnknown) {
        Map<BloodType, Long> counts = byBloodType(rows);
        Stream<CountRow> groups = Arrays.stream(BloodType.values())
            .map(type -> new CountRow(type.getLabel(), counts.getOrDefault(type, 0L)));
        if (!withUnknown) {
            return groups.toList();
        }
        long unknown = rows.stream().filter(row -> row.getBloodType() == null).mapToLong(BloodTypeCount::getTotal).sum();
        return Stream.concat(groups, Stream.of(new CountRow("Unknown", unknown))).toList();
    }

    private static <E> List<CountRow> zeroFilled(E[] values, Function<E, String> label, Map<E, Long> counts) {
        return Arrays.stream(values).map(value -> new CountRow(label.apply(value), counts.getOrDefault(value, 0L))).toList();
    }
}
