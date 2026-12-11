package com.bloodlink.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

import com.bloodlink.domain.BatchWriteOff;

/**
 * The write-off ledger (V18), append-only via a bare Repository; written only by BatchWriteOffService,
 * read by the batch history.
 */
public interface BatchWriteOffRepository extends Repository<BatchWriteOff, UUID> {

    <S extends BatchWriteOff> S save(S writeOff);

    Optional<BatchWriteOff> findById(UUID id);

    /** One batch's write-offs, oldest first, with who made them loaded. */
    @Query("""
        select w from BatchWriteOff w
          join fetch w.writtenOffBy
         where w.batch.id = :batchId
         order by w.writtenOffAt asc, w.id asc
        """)
    List<BatchWriteOff> findForBatch(@Param("batchId") UUID batchId);

    /** Units written off citywide from {@code from} (inclusive) to {@code to} (exclusive), the entries and the banks. */
    @Query("""
        select coalesce(sum(w.units), 0) as units,
               count(w.id) as entries,
               count(distinct w.batch.bloodBank.id) as bloodBanks
          from BatchWriteOff w
         where w.writtenOffAt >= :from and w.writtenOffAt < :to
        """)
    WrittenOffTotals summariseBetween(@Param("from") Instant from, @Param("to") Instant to);

    /** Totals of the write-offs in a period. */
    interface WrittenOffTotals {
        long getUnits();
        long getEntries();
        long getBloodBanks();
    }
}
