package com.bloodlink.common;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

/** Applies PersonName.problemWith and reports its own sentence (fixed text, never the value typed) as the field's message. */
public class ValidPersonNameValidator implements ConstraintValidator<ValidPersonName, String> {

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        String problem = PersonName.problemWith(value);
        if (problem == null) {
            return true;
        }
        context.disableDefaultConstraintViolation();
        context.buildConstraintViolationWithTemplate(problem).addConstraintViolation();
        return false;
    }
}
