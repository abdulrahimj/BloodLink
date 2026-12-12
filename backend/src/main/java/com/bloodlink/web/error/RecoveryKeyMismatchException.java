package com.bloodlink.web.error;

/**
 * A phone number and recovery key that do not match (Business Rule 46): 401 with the message on "recoveryKey". The same
 * answer whether the number is unknown, belongs to someone with no key, or the key is wrong, so it reveals nothing; it
 * counts as a failed sign-in for that number (Business Rule 34). Named on a field, as every 401 about something typed is.
 */
public class RecoveryKeyMismatchException extends RuntimeException {

    public RecoveryKeyMismatchException(String message) {
        super(message);
    }
}
