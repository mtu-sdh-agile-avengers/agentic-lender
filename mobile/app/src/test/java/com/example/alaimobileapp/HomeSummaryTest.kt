package com.example.alaimobileapp

import com.example.alaimobileapp.Common.formatEuroShort
import com.example.alaimobileapp.Common.initials
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.LoanStatus
import com.example.alaimobileapp.Data.PaymentKind
import com.example.alaimobileapp.Data.PropertySpec
import com.example.alaimobileapp.Data.PropertyType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HomeSummaryTest {
    private fun application(status: LoanStatus, brokerId: String? = null) = LoanApplicationData(
        id = "app", borrowerId = "me", annualIncome = 80_000.0, annualDebt = 0.0, deposit = 50_000.0,
        termYears = 30, firstTimeBuyer = true,
        property = PropertySpec(
            county = "Cork", sqm = 100.0, bedrooms = 3, bathrooms = 2,
            type = PropertyType.entries.first(), ber = null, askingPrice = 350_000.0, address = "1 Main St"
        ),
        loanAmount = 300_000.0, ltv = 85.7, status = status, statusHistory = emptyList(),
        riskTier = null, decision = null, createdAt = 0L, brokerId = brokerId
    )

    @Test
    fun nextStepFollowsTheStatus() {
        assertEquals("A broker will pick up 1 Main St, Cork soon", application(LoanStatus.APPLIED).nextStep)
        assertEquals("1 Main St, Cork is waiting for its AI assessment", application(LoanStatus.APPLIED, "b").nextStep)
        assertEquals("An underwriter is reviewing 1 Main St, Cork", application(LoanStatus.AI_DELIBERATED).nextStep)
        assertNull(application(LoanStatus.FUNDED).nextStep)
        assertNull(application(LoanStatus.CLOSED).nextStep)
    }

    @Test
    fun progressCountsFinishedStages() {
        assertEquals(1, application(LoanStatus.APPLIED).stagesDone)
        assertEquals(4, application(LoanStatus.FUNDED).stagesDone)
        assertNull(application(LoanStatus.CLOSED).stagesDone)
    }

    @Test
    fun shortAmounts() {
        assertEquals("€290k", formatEuroShort(290_000.0))
        assertEquals("€1m", formatEuroShort(999_900.0))
        assertEquals("€1.25m", formatEuroShort(1_250_000.0))
        assertEquals("€10m", formatEuroShort(10_000_000.0))
    }

    @Test
    fun initialsUseFirstAndLastName() {
        assertEquals("BB", initials("Bríd Borrower"))
        assertEquals("AC", initials("Anna Maria Corr"))
        assertEquals("B", initials("Bríd"))
        assertEquals("", initials(null))
    }

    @Test
    fun `fast-track can be paid only after the application fee`() {
        val unpaid = application(LoanStatus.APPLIED)
        assertEquals(listOf(PaymentKind.VERIFICATION_FEE), PaymentKind.entries.filter(unpaid::canPay))

        val feePaid = unpaid.copy(verificationFeePaid = true)
        assertEquals(listOf(PaymentKind.FAST_TRACK), PaymentKind.entries.filter(feePaid::canPay))

        val bothPaid = feePaid.copy(fastTrackPaid = true)
        assertEquals(emptyList<PaymentKind>(), PaymentKind.entries.filter(bothPaid::canPay))
    }

    @Test
    fun `nothing can be paid on a closed application`() {
        val closed = application(LoanStatus.CLOSED)
        assertEquals(emptyList<PaymentKind>(), PaymentKind.entries.filter(closed::canPay))
    }
}
