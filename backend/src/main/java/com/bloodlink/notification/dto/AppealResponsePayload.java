package com.bloodlink.notification.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import jakarta.validation.constraints.Pattern;

public record AppealResponsePayload(
    @NotBlank @Pattern(regexp = "(?i)ACCEPTED|DECLINED") @Size(max = 16) String decision,
    @NotBlank @Size(min = 5, max = 500) String reason
) {}
