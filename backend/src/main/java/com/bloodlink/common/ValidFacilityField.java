package com.bloodlink.common;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.util.function.UnaryOperator;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;

/**
 * One of a new blood bank's or hospital's fields must meet its rule (Business Rules 19 and 45): FacilityName, AreaName's
 * location wording, or FacilityPhone. Blank and null are judged too, so the field needs no separate @NotBlank and every
 * message comes from one place; the payload reports every field's problem together.
 */
@Documented
@Constraint(validatedBy = ValidFacilityFieldValidator.class)
@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
public @interface ValidFacilityField {

    /** Which field this is, and so which rule applies. */
    Field value();

    String message() default "This value does not meet its rule.";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    /** The three facility fields, each with the shared rule that judges it (a sentence, or null when acceptable). */
    enum Field {
        NAME(FacilityName::problemWith),
        LOCATION(AreaName::locationProblem),
        CONTACT_PHONE(FacilityPhone::problemWith);

        private final UnaryOperator<String> rule;

        Field(UnaryOperator<String> rule) {
            this.rule = rule;
        }

        String problemWith(String value) {
            return rule.apply(value);
        }
    }
}
