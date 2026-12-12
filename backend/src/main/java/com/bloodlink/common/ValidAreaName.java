package com.bloodlink.common;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;

/**
 * A donor's area or community must meet AreaName (Business Rule 45). Blank and null are judged too, so the field needs no separate @NotBlank and every message comes from one place.
 */
@Documented
@Constraint(validatedBy = ValidAreaNameValidator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface ValidAreaName {

    String message() default "This value does not meet its rule.";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}
