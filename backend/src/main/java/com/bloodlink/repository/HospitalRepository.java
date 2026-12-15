package com.bloodlink.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.bloodlink.domain.Hospital;

import jakarta.persistence.LockModeType;

public interface HospitalRepository extends JpaRepository<Hospital, UUID> {

    /** Backs GET /api/hospitals — a stable, human-friendly listing order, matching
     *  how BloodBankRepository orders its own seeded reference rows. */
    List<Hospital> findAllByOrderByNameAsc();

    /** Whether a hospital with this name already exists, ignoring case — the
     *  pre-flight duplicate check for Business Rule 19, as on BloodBankRepository. */
    boolean existsByNameIgnoreCase(String name);

    /** The same check for a renamed hospital, leaving the hospital itself out (Business Rule 19's edit). */
    boolean existsByNameIgnoreCaseAndIdNot(String name, UUID id);

    /** Locks one hospital row so two administrators editing it take turns (Business Rule 19). */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select h from Hospital h where h.id = :id")
    Optional<Hospital> lockById(@Param("id") UUID id);
}
