package com.bloodlink.repository;

import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.bloodlink.domain.UserAvatar;

/** Profile photos by account id (Business Rule 41). */
public interface UserAvatarRepository extends JpaRepository<UserAvatar, UUID> {
}
