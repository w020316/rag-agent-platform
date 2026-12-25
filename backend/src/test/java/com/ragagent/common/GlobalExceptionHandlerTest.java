package com.ragagent.common;

import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.HttpRequestMethodNotSupportedException;

import java.sql.SQLException;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;

class GlobalExceptionHandlerTest {

    private final GlobalExceptionHandler handler = new GlobalExceptionHandler();

    @Test
    void sqlStatesShouldMapToCorrectHttpStatusAndSafeChineseMessages() {
        DataIntegrityViolationException tooLong = new DataIntegrityViolationException("value too long",
                new SQLException("value too long for type character varying(128)", "22001"));
        ResponseEntity<ApiResponse<Void>> r1 = handler.handleDataIntegrity(tooLong);
        assertEquals(HttpStatus.BAD_REQUEST, r1.getStatusCode());
        assertEquals(400, r1.getBody().getCode());
        assertFalse(r1.getBody().getMessage().contains("character varying"));

        DataIntegrityViolationException dup = new DataIntegrityViolationException("duplicate",
                new SQLException("duplicate key value violates unique constraint", "23505"));
        assertEquals(HttpStatus.CONFLICT, handler.handleDataIntegrity(dup).getStatusCode());

        DataIntegrityViolationException badDate = new DataIntegrityViolationException("date",
                new SQLException("invalid input syntax for type timestamp", "22007"));
        assertEquals(HttpStatus.BAD_REQUEST, handler.handleDataIntegrity(badDate).getStatusCode());
        assertEquals(HttpStatus.CONFLICT, handler.handleDuplicateKey(new DuplicateKeyException("dup")).getStatusCode());
    }

    @Test
    void httpAndParseExceptionsShouldKeepRealHttpStatusAndFixedChinese() throws Exception {
        HttpRequestMethodNotSupportedException m405 = new HttpRequestMethodNotSupportedException("GET", Set.of("POST"));
        assertEquals(HttpStatus.METHOD_NOT_ALLOWED, handler.handleMethodNotSupported(m405).getStatusCode());
        assertEquals(405, handler.handleMethodNotSupported(m405).getBody().getCode());

        HttpMediaTypeNotSupportedException m415 = new HttpMediaTypeNotSupportedException(
                MediaType.TEXT_PLAIN, List.of(MediaType.APPLICATION_JSON));
        assertEquals(HttpStatus.UNSUPPORTED_MEDIA_TYPE, handler.handleMediaTypeNotSupported(m415).getStatusCode());
        assertEquals(415, handler.handleMediaTypeNotSupported(m415).getBody().getCode());

        DateTimeParseException parseEx;
        try {
            java.time.LocalDate.parse("2026-13-99");
            throw new IllegalStateException("unreachable");
        } catch (DateTimeParseException e) {
            parseEx = e;
        }
        assertEquals(400, handler.handleDateParse(parseEx).getBody().getCode());
        assertTrue(handler.handleDateParse(parseEx).getBody().getMessage().contains("yyyy-MM-dd"));

        assertEquals(HttpStatus.BAD_REQUEST, handler.handleUnreadable(new HttpMessageNotReadableException("JSON parse error")).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, handler.handleTypeMismatch(nullSafeTypeMismatch()).getStatusCode());
    }

    private org.springframework.web.method.annotation.MethodArgumentTypeMismatchException nullSafeTypeMismatch() {
        return new org.springframework.web.method.annotation.MethodArgumentTypeMismatchException(
                "abc", Long.class, "topK", null, new NumberFormatException("For input string"));
    }
}
