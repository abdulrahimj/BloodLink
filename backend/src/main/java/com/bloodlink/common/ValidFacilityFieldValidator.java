package com.bloodlink.common;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

/** Applies the facility field's rule and reports its own sentence (fixed text, never the value typed) as the message. */
public class ValidFacilityFieldValidator implements ConstraintValidator<ValidFacilityField, String> {

    private ValidFacilityField.Field field;

    @Override
    public void initialize(ValidFacilityField annotation) {
        this.field = annotation.value();
    }

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        String problem = field.problemWith(value);
        if (problem == null) {
            return true;
        }
        context.disableDefaultConstraintViolation();
        context.buildConstraintViolationWithTemplate(problem).addConstraintViolation();
        return false;
    }
}
