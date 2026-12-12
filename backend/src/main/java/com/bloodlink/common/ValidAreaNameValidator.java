package com.bloodlink.common;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

/** Applies AreaName.problemWith and reports its own sentence (fixed text, never the value typed) as the field's message. */
public class ValidAreaNameValidator implements ConstraintValidator<ValidAreaName, String> {

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        String problem = AreaName.problemWith(value);
        if (problem == null) {
            return true;
        }
        context.disableDefaultConstraintViolation();
        context.buildConstraintViolationWithTemplate(problem).addConstraintViolation();
        return false;
    }
}
