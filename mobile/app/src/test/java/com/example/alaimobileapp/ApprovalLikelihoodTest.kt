package com.example.alaimobileapp

import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.LoanStatus
import com.example.alaimobileapp.Data.PropertySpec
import com.example.alaimobileapp.Data.PropertyType
import com.example.alaimobileapp.Data.RiskTier
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ApprovalLikelihoodTest {
    private fun application(tier: RiskTier?, chance: Double?) = LoanApplicationData(
        id = "app", borrowerId = "me", annualIncome = 80_000.0, annualDebt = 0.0, deposit = 50_000.0,
        termYears = 30, firstTimeBuyer = true,
        property = PropertySpec(
            county = "Cork", sqm = 100.0, bedrooms = 3, bathrooms = 2,
            type = PropertyType.entries.first(), ber = null, askingPrice = 350_000.0, address = null
        ),
        loanAmount = 300_000.0, ltv = 85.7, status = LoanStatus.AI_DELIBERATED, statusHistory = emptyList(),
        riskTier = tier, decision = null, createdAt = 0L, approvalChancePercent = chance
    )

    @Test
    fun showsThePercentageNextToTheLikelihood() {
        assertEquals("94% · High", application(RiskTier.LOW, 94.0).approvalLikelihood)
        assertEquals("12% · Low", application(RiskTier.HIGH, 12.0).approvalLikelihood)
    }

    @Test
    fun fallsBackToTheTierWithoutAPercentage() {
        assertEquals("Medium", application(RiskTier.MEDIUM, null).approvalLikelihood)
    }

    @Test
    fun nothingToShowBeforeTheAssessment() {
        assertNull(application(null, null).approvalLikelihood)
    }
}
