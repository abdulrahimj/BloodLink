package com.bloodlink.bloodbank;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.TextStyle;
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

import com.bloodlink.admin.report.ReportInsightQueries;
import com.bloodlink.admin.report.ReportRange;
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
import com.bloodlink.repository.BloodInventoryBatchRepository;
import com.bloodlink.repository.BloodRequestContributionRepository;
import com.bloodlink.repository.BloodRequestRepository;
import com.bloodlink.repository.BloodTypeCount;
import com.bloodlink.repository.DonationRepository;
import com.bloodlink.repository.DonorRepository;
import com.bloodlink.stock.StockPolicy;

/** Aggregate-only reports for one blood bank. Every query is scoped by the bank id resolved from the signed-in staff account. */
@Service
public class BankReportSummaryService {
    private final BloodInventoryBatchRepository batches;
    private final BloodRequestRepository requests;
    private final BloodRequestContributionRepository contributions;
    private final DonationRepository donations;
    private final DonorRepository donors;
    private final StockPolicy stockPolicy;
    private final ReportInsightQueries insights;

    BankReportSummaryService(BloodInventoryBatchRepository batches, BloodRequestRepository requests,
                             BloodRequestContributionRepository contributions, DonationRepository donations,
                             DonorRepository donors, StockPolicy stockPolicy, ReportInsightQueries insights) {
        this.batches = batches;
        this.requests = requests;
        this.contributions = contributions;
        this.donations = donations;
        this.donors = donors;
        this.stockPolicy = stockPolicy;
        this.insights = insights;
    }

    public LocalDate stockDate() { return stockPolicy.today(); }

    @Transactional(readOnly = true)
    public StockReport stock(UUID bankId, String bankName, LocalDate today) {
        var rows = batches.summariseGroupsForBank(bankId, today, StockPolicy.expiringSoonCutoff(today));
        Map<BloodType, BloodInventoryBatchRepository.GroupStockRow> byType = rows.stream()
            .collect(Collectors.toMap(BloodInventoryBatchRepository.GroupStockRow::getBloodType, Function.identity()));
        List<StockGroupRow> groups = Arrays.stream(BloodType.values()).map(type -> {
            long units = byType.containsKey(type) ? byType.get(type).getUsableUnits() : 0;
            return new StockGroupRow(type.getLabel(), units, StockStatus.fromUnits((int) units));
        }).toList();
        long total = groups.stream().mapToLong(StockGroupRow::units).sum();
        long expiring = rows.stream().mapToLong(BloodInventoryBatchRepository.GroupStockRow::getExpiringSoonUnits).sum();
        long expired = rows.stream().mapToLong(BloodInventoryBatchRepository.GroupStockRow::getExpiredUnits).sum();
        int critical = (int) groups.stream().filter(g -> g.status() == StockStatus.CRITICAL).count();
        int low = (int) groups.stream().filter(g -> g.status() == StockStatus.LOW).count();
        return new StockReport(total, expiring, expired, StockPolicy.EXPIRING_SOON_WINDOW_DAYS,
            groups, List.of(new StockBankRow(bankName, total, critical, low, groups)));
    }

    @Transactional(readOnly = true)
    public RequestReport requests(UUID bankId, ReportRange range) {
        Map<RequestStatus, Long> statusCounts = requests.countBankReportByStatus(bankId, range.startInstant(), range.endInstantExclusive())
            .stream().collect(Collectors.toMap(BloodRequestRepository.StatusCount::getStatus, BloodRequestRepository.StatusCount::getTotal));
        Map<UrgencyLevel, Long> urgencyCounts = requests.countBankReportByUrgency(bankId, range.startInstant(), range.endInstantExclusive())
            .stream().collect(Collectors.toMap(BloodRequestRepository.UrgencyCount::getUrgency, BloodRequestRepository.UrgencyCount::getTotal));
        long fulfilled = statusCounts.getOrDefault(RequestStatus.FULFILLED, 0L);
        long decided = fulfilled + statusCounts.getOrDefault(RequestStatus.REJECTED, 0L);
        ReportInsightQueries.RequestInsights extra = insights.requests(bankId, range);
        return new RequestReport(range.from(), range.to(), statusCounts.values().stream().mapToLong(Long::longValue).sum(),
            zeroFilled(RequestStatus.values(), RequestStatus::name, statusCounts), decided,
            decided == 0 ? null : (double) fulfilled / decided,
            requests.countBankReportMultiBank(bankId, range.startInstant(), range.endInstantExclusive()),
            bloodTypes(contributions.sumUnitsForBankByBloodTypeInRange(
                bankId, range.startInstant(), range.endInstantExclusive()), false),
            zeroFilled(UrgencyLevel.values(), UrgencyLevel::name, urgencyCounts),
            extra.medianHoursToFill(), extra.urgency(), extra.byMonth(), extra.demandByBloodType(), extra.byHospital(),
            extra.unitsByBank());
    }

    @Transactional(readOnly = true)
    public DonationReport donations(UUID bankId, String bankName, ReportRange range) {
        Map<YearMonth, Long> perMonth = donations.countMonthlyAtBankBetween(bankId, range.from(), range.to()).stream()
            .collect(Collectors.toMap(row -> YearMonth.from(row.getBucket()), DonationRepository.MonthlyDonationCount::getTotal));
        List<MonthRow> months = range.months().stream().map(month -> new MonthRow(month.toString(),
            month.getMonth().getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + " " + month.getYear(), perMonth.getOrDefault(month, 0L))).toList();
        long total = donations.countByBloodBankIdAndDonationDateBetween(bankId, range.from(), range.to());
        ReportInsightQueries.DonationInsights extra = insights.donations(bankId, range);
        return new DonationReport(range.from(), range.to(), total, months,
            List.of(new CountRow(bankName, total)), bloodTypes(donations.countPerBloodTypeAtBankBetween(bankId, range.from(), range.to()), false),
            extra.firstTimeDonations(), extra.uniqueDonors(), extra.firstTimeByMonth(), insights.appeals(bankId, range));
    }

    /** Units written off at this bank in the range (Business Rule 24). */
    @Transactional(readOnly = true)
    public WriteOffReport writeOffs(UUID bankId, String bankName, ReportRange range) {
        return insights.writeOffs(bankId, List.of(bankName), range);
    }

    @Transactional(readOnly = true)
    public DonorReport donors(UUID bankId, LocalDate today) {
        long total = donors.countBankRoster(bankId);
        LocalDate cutoff = Donor.eligibilityCutoff(today);
        long eligible = donors.countBankRosterEligible(bankId, cutoff);
        return new DonorReport(total, eligible, total - eligible, bloodTypes(donors.countBankRosterByBloodType(bankId), true),
            bloodTypes(donors.countBankRosterEligibleByBloodType(bankId, cutoff), true));
    }

    private static Map<BloodType, Long> byBloodType(List<BloodTypeCount> rows) {
        return rows.stream().filter(row -> row.getBloodType() != null)
            .collect(Collectors.toMap(BloodTypeCount::getBloodType, BloodTypeCount::getTotal));
    }

    private static List<CountRow> bloodTypes(List<BloodTypeCount> rows, boolean unknown) {
        Map<BloodType, Long> counts = byBloodType(rows);
        Stream<CountRow> values = Arrays.stream(BloodType.values()).map(type -> new CountRow(type.getLabel(), counts.getOrDefault(type, 0L)));
        if (!unknown) return values.toList();
        long untyped = rows.stream().filter(row -> row.getBloodType() == null).mapToLong(BloodTypeCount::getTotal).sum();
        return Stream.concat(values, Stream.of(new CountRow("Unknown", untyped))).toList();
    }

    private static <E> List<CountRow> zeroFilled(E[] values, Function<E, String> label, Map<E, Long> counts) {
        return Arrays.stream(values).map(value -> new CountRow(label.apply(value), counts.getOrDefault(value, 0L))).toList();
    }
}
