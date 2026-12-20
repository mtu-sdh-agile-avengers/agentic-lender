package com.example.alaimobileapp

import com.example.alaimobileapp.Data.MAX_SUPPORT_DESCRIPTION
import com.example.alaimobileapp.Data.supportMessageError
import com.example.alaimobileapp.Data.supportSubjectError
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class SupportFormTest {
    @Test
    fun `subject is required`() {
        assertEquals("Enter a subject", supportSubjectError("   "))
        assertNull(supportSubjectError("Receipt missing"))
    }

    @Test
    fun `message is required and needs some detail`() {
        assertEquals("Enter a message", supportMessageError(" \n ", 0))
        assertNotNull(supportMessageError("  too short   ".trim(), 9))
        assertNull(supportMessageError("ten chars!", 10))
    }

    @Test
    fun `subject and message share the length limit`() {
        val message = "a".repeat(MAX_SUPPORT_DESCRIPTION - 5)
        assertNull(supportMessageError(message, MAX_SUPPORT_DESCRIPTION))
        assertNotNull(supportMessageError(message, MAX_SUPPORT_DESCRIPTION + 1))
    }
}
