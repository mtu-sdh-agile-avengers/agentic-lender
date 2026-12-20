package com.example.alaimobileapp.Data

import kotlin.math.pow
import kotlin.math.roundToInt

/** Signed-in user. Comes from AL-Core (GET /api/v1/users/me); role is e.g. "retail_borrower". */
data class AppUser(val uid: String, val name: String, val email: String, val role: String? = null)

/**
 * Fees a borrower can pay for an application. [apiValue] is AL-Core's `feeType`.
 * AL-Core sets the amount charged; [amountEur] is the same figure, shown before paying.
 */
enum class PaymentKind(val title: String, val description: String, val amountEur: Double, val apiValue: String) {
    VERIFICATION_FEE(
        "Application verification fee",
        "Standard charge for reviewing your application.",
        49.0,
        "application_verification"
    ),
    FAST_TRACK(
        "Fast-track appraisal",
        "Priority property appraisal so your application reaches review sooner.",
        149.0,
        "appraisal_processing"
    );

    companion object {
        fun fromApi(value: String): PaymentKind? = entries.firstOrNull { it.apiValue == value }
    }
}

// ---------- Loan applications (AL-Core /api/v1/loan-applications) ----------

/** Lifecycle of a loan application, as AL-Core reports it. apiValue = the API's spelling. */
enum class LoanStatus(val apiValue: String) {
    APPLIED("Applied"),
    AI_DELIBERATED("AI Deliberated"),
    UNDERWRITER_APPROVED("Underwriter Approved"),
    FUNDED("Funded"),
    CLOSED("Closed");

    companion object {
        fun fromApi(value: String): LoanStatus = entries.firstOrNull { it.apiValue == value } ?: APPLIED
    }
}

/**
 * The AI committee's risk tier. It is a *risk*, so it reads the other way round as an
 * approval likelihood: low risk = high likelihood.
 */
enum class RiskTier(val apiValue: String, val approvalLikelihood: String) {
    LOW("Low", "High"),
    MEDIUM("Medium", "Medium"),
    HIGH("High", "Low");

    companion object {
        fun fromApi(value: String?): RiskTier? = entries.firstOrNull { it.apiValue == value }
    }
}

data class StatusChange(val status: LoanStatus, val changedById: String, val changedAt: Long)

data class UnderwritingDecision(val approved: Boolean, val reason: String, val conditions: List<String>)

/** What the borrower submits (body of POST /api/v1/loan-applications). */
data class NewLoanApplication(
    /** Not sent yet: AL-Core has no name field (see AlCoreApi.submitLoanApplication). */
    val name: String,
    val annualIncome: Double,
    val annualDebt: Double,
    val deposit: Double,
    val termYears: Int,
    val firstTimeBuyer: Boolean,
    val property: PropertySpec
)

/** Submitted, AI assessment, underwriter approval, funded. */
const val STAGE_COUNT = 4

/**
 * One of the borrower's loan applications, as returned by AL-Core.
 * loanAmount, ltv (in %), status and riskTier come from the server; DTI and the monthly
 * repayment are estimated here because the API does not return them.
 */
data class LoanApplicationData(
    val id: String,
    /** Only set once AL-Core stores loan names; until then the property label is shown. */
    val name: String? = null,
    val borrowerId: String,
    val annualIncome: Double,
    val annualDebt: Double,
    val deposit: Double,
    val termYears: Int,
    val firstTimeBuyer: Boolean,
    val property: PropertySpec,
    val loanAmount: Double,
    val ltv: Double,
    val status: LoanStatus,
    val statusHistory: List<StatusChange>,
    val riskTier: RiskTier?,
    val decision: UnderwritingDecision?,
    val createdAt: Long,
    /** Set once a broker has claimed the application; the borrower can message them from then on. */
    val brokerId: String? = null,
    /** Set once a bank officer is assigned. */
    val bankOfficerId: String? = null,
    /** The latest AI assessment, if one was started. */
    val assessmentId: String? = null,
    /** The AI's approval chance in %. AL-Core's list leaves it out; only the single application has it. */
    val approvalChancePercent: Double? = null,
    // Fees paid for this application (from AL-Core's payment history)
    val verificationFeePaid: Boolean = false,
    val fastTrackPaid: Boolean = false
) {
    val displayName: String get() = name?.takeIf { it.isNotBlank() } ?: property.label

    val propertyValue: Double get() = property.askingPrice ?: 0.0

    val monthlyPayment: Double get() = LoanCalculator.monthlyPayment(loanAmount, termYears)

    /** Estimated debt-to-income in %: existing debts plus the new repayment, over gross income. */
    val dti: Double
        get() = if (annualIncome > 0) (annualDebt / 12.0 + monthlyPayment) / (annualIncome / 12.0) * 100.0 else 100.0

    val tips: List<String>
        get() = LoanCalculator.assess(annualIncome, annualDebt, deposit, termYears, propertyValue).tips

    /** Still open: it can be withdrawn and its next stage is in progress. */
    val isOpen: Boolean get() = status == LoanStatus.APPLIED || status == LoanStatus.AI_DELIBERATED

    /** Why a Closed application closed (the API uses one status for all of these). */
    val closedReason: String?
        get() = when {
            status != LoanStatus.CLOSED -> null
            decision?.approved == false -> "Declined"
            statusHistory.any { it.status == LoanStatus.FUNDED } -> "Completed"
            statusHistory.lastOrNull { it.status == LoanStatus.CLOSED }?.changedById == borrowerId -> "Withdrawn"
            else -> "Closed"
        }

    val statusTitle: String
        get() = when (status) {
            LoanStatus.APPLIED -> "Awaiting AI assessment"
            LoanStatus.AI_DELIBERATED -> "Awaiting underwriter decision"
            LoanStatus.UNDERWRITER_APPROVED -> "Approved, awaiting funding"
            LoanStatus.FUNDED -> "Funded"
            LoanStatus.CLOSED -> closedReason ?: "Closed"
        }

    val loanNoteState: String
        get() = when (status) {
            LoanStatus.APPLIED -> "Draft note issued"
            LoanStatus.AI_DELIBERATED -> "Note under review"
            LoanStatus.UNDERWRITER_APPROVED -> "Note approved, awaiting funding"
            LoanStatus.FUNDED -> "Note active"
            LoanStatus.CLOSED -> "Note closed"
        }

    /** "94% · High" once the AI has assessed it ("High" until the percentage is loaded), otherwise null. */
    val approvalLikelihood: String?
        get() = riskTier?.let { tier ->
            approvalChancePercent?.let { "${it.roundToInt()}% · ${tier.approvalLikelihood}" } ?: tier.approvalLikelihood
        }

    /** Stages finished, out of [STAGE_COUNT]; null once closed. */
    val stagesDone: Int? get() = if (status == LoanStatus.CLOSED) null else status.ordinal + 1

    /** Where it is now, e.g. "Step 3 of 4 · Underwriter review". */
    val stepLabel: String
        get() = when (status) {
            LoanStatus.APPLIED -> "Step 2 of $STAGE_COUNT · AI assessment"
            LoanStatus.AI_DELIBERATED -> "Step 3 of $STAGE_COUNT · Underwriter review"
            LoanStatus.UNDERWRITER_APPROVED -> "Step 4 of $STAGE_COUNT · Funding"
            LoanStatus.FUNDED, LoanStatus.CLOSED -> statusTitle
        }

    /** What is happening now, for the banner on Home; null when nothing more will. */
    val nextStep: String?
        get() = when (status) {
            LoanStatus.APPLIED ->
                if (brokerId == null) "A broker will pick up $displayName soon" else "$displayName is waiting for its AI assessment"
            LoanStatus.AI_DELIBERATED -> "An underwriter is reviewing $displayName"
            LoanStatus.UNDERWRITER_APPROVED -> "$displayName is approved and waiting for funding"
            LoanStatus.FUNDED, LoanStatus.CLOSED -> null
        }

    fun changedAt(stage: LoanStatus): Long? = statusHistory.lastOrNull { it.status == stage }?.changedAt

    fun hasPaid(kind: PaymentKind): Boolean = when (kind) {
        PaymentKind.VERIFICATION_FEE -> verificationFeePaid
        PaymentKind.FAST_TRACK -> fastTrackPaid
    }

    /** The application fee comes first: until it is paid, nothing else can be paid. */
    fun needsApplicationFeeFirst(kind: PaymentKind): Boolean =
        kind != PaymentKind.VERIFICATION_FEE && !hasPaid(kind) && !verificationFeePaid

    fun canPay(kind: PaymentKind): Boolean = isOpen && !hasPaid(kind) && !needsApplicationFeeFirst(kind)
}

data class LoanAssessment(
    val loanAmount: Double,
    val ltv: Double,
    val dti: Double,
    val monthlyPayment: Double,
    val approvalScore: Int,
    val tips: List<String>
) {
    val approvalLabel: String
        get() = when {
            approvalScore >= 75 -> "High"
            approvalScore >= 50 -> "Medium"
            else -> "Low"
        }
}

data class MaxBorrow(
    val maxLoan: Double,
    val maxPropertyPrice: Double,
    val limitingFactor: String
)

/** Stand in math for borrow estimator*/
object LoanCalculator {
    const val ANNUAL_RATE = 0.039         // lender's offered rate (same as AL-Core and the AI engine)
    const val MAX_INCOME_MULTIPLE = 4.0   // lending cap: 4x gross income
    const val MAX_LTV = 90.0              // percent
    const val MAX_DTI = 36.0              // percent

    fun monthlyPayment(principal: Double, termYears: Int, annualRate: Double = ANNUAL_RATE): Double {
        if (principal <= 0.0 || termYears <= 0) return 0.0
        val r = annualRate / 12.0
        val n = termYears * 12
        return principal * r / (1 - (1 + r).pow(-n))
    }

    fun principalFor(payment: Double, termYears: Int, annualRate: Double = ANNUAL_RATE): Double {
        if (payment <= 0.0 || termYears <= 0) return 0.0
        val r = annualRate / 12.0
        val n = termYears * 12
        return payment * (1 - (1 + r).pow(-n)) / r
    }

    fun assess(
        annualIncome: Double,
        annualDebt: Double,
        deposit: Double,
        termYears: Int,
        propertyValue: Double
    ): LoanAssessment {
        val loan = (propertyValue - deposit).coerceAtLeast(0.0)
        val payment = monthlyPayment(loan, termYears)
        val monthlyIncome = annualIncome / 12.0
        val ltv = if (propertyValue > 0) loan / propertyValue * 100.0 else 0.0
        val dti = if (monthlyIncome > 0) (annualDebt / 12.0 + payment) / monthlyIncome * 100.0 else 100.0

        var score = 100
        val tips = mutableListOf<String>()

        if (ltv > 90) {
            score -= 45
        } else if (ltv > 80) {
            score -= 15
        }
        if (ltv > 80) {
            val extra = propertyValue * 0.20 - deposit
            tips += "A deposit about ${money(extra)} larger would bring your LTV down to 80%."
        }

        if (dti > 43) {
            score -= 40
        } else if (dti > 36) {
            score -= 20
        } else if (dti > 28) {
            score -= 5
        }
        if (dti > 36) {
            tips += "Paying down existing debts or choosing a longer term would lower your DTI."
        }

        if (loan > annualIncome * MAX_INCOME_MULTIPLE) {
            score -= 30
            tips += "This loan is above ${MAX_INCOME_MULTIPLE.toInt()}x your gross income."
        }

        if (tips.isEmpty()) tips += "Your figures look strong. Next step: get your documents verified."

        return LoanAssessment(
            loanAmount = loan,
            ltv = ltv,
            dti = dti,
            monthlyPayment = payment,
            approvalScore = score.coerceIn(0, 100),
            tips = tips
        )
    }

    fun maxBorrow(annualIncome: Double, annualDebt: Double, deposit: Double, termYears: Int): MaxBorrow {
        val byIncome = annualIncome * MAX_INCOME_MULTIPLE
        val byLtv = deposit * (MAX_LTV / (100.0 - MAX_LTV))   // loan <= 9x deposit at 90% LTV
        val paymentCap = (annualIncome / 12.0 * MAX_DTI / 100.0 - annualDebt / 12.0).coerceAtLeast(0.0)
        val byDti = principalFor(paymentCap, termYears)

        val limits = listOf(
            byIncome to "the ${MAX_INCOME_MULTIPLE.toInt()}x income lending cap",
            byLtv to "the ${MAX_LTV.toInt()}% loan-to-value limit (your deposit)",
            byDti to "the ${MAX_DTI.toInt()}% debt-to-income limit"
        )
        val tightest = limits.minByOrNull { it.first }!!
        val maxLoan = tightest.first.coerceAtLeast(0.0)
        return MaxBorrow(maxLoan, maxLoan + deposit, tightest.second)
    }

    /** e.g. "3.9%" */
    val ratePercentLabel: String get() = String.format(java.util.Locale.UK, "%.1f%%", ANNUAL_RATE * 100)

    private fun money(v: Double): String = "€" + String.format(java.util.Locale.UK, "%,.0f", v.coerceAtLeast(0.0))
}


/**
 * Dwelling types AL-Core and the valuation model accept. apiValue = the API's spelling.
 */
enum class PropertyType(val label: String, val apiValue: String) {
    APARTMENT("Apartment", "Apartment"),
    STUDIO("Studio", "Studio"),
    DUPLEX("Duplex", "Duplex"),
    TERRACED("Terraced house", "Terrace"),
    END_OF_TERRACE("End-of-terrace house", "End of Terrace"),
    TOWNHOUSE("Townhouse", "Townhouse"),
    SEMI_DETACHED("Semi-detached house", "Semi-D"),
    DETACHED("Detached house", "Detached"),
    BUNGALOW("Bungalow", "Bungalow");

    companion object {
        fun fromApi(value: String): PropertyType = entries.firstOrNull { it.apiValue == value } ?: SEMI_DETACHED
    }
}

/** The 15 Irish BER grades; the name is the API's spelling. */
enum class BerRating(val label: String) {
    A1("A1"), A2("A2"), A3("A3"),
    B1("B1"), B2("B2"), B3("B3"),
    C1("C1"), C2("C2"), C3("C3"),
    D1("D1"), D2("D2"),
    E1("E1"), E2("E2"),
    F("F"), G("G");

    companion object {
        fun fromApi(value: String?): BerRating? = entries.firstOrNull { it.name == value }
    }
}

/** A property, as entered in the Fair-Price Checker and sent with a loan application. */
data class PropertySpec(
    val county: String,
    val sqm: Double,
    val bedrooms: Int,
    val bathrooms: Int,
    val type: PropertyType,
    /** null = unknown or exempt */
    val ber: BerRating?,
    /** Optional for a valuation, required for a loan application. */
    val askingPrice: Double? = null,
    val address: String? = null
) {
    /** Short name for the property, e.g. "3-bed Semi-detached house, Cork" or "12 Main St, Cork". */
    val label: String
        get() = address?.takeIf { it.isNotBlank() }?.let { "${it.trim()}, $county" }
            ?: "$bedrooms-bed ${type.label}, $county"

    companion object {
        // Limits AL-Core and the valuation model accept
        const val MIN_SQM = 20.0
        const val MAX_SQM = 600.0
        const val MAX_BEDROOMS = 10
        const val MAX_BATHROOMS = 10
    }
}

enum class PriceVerdict(val label: String) {
    GOOD_VALUE("Good value"),
    FAIR("Fairly priced"),
    OVERPRICED("Looks overpriced")
}

/** The AI valuation model's answer (AL-Core POST /api/v1/valuations). */
data class ValuationResult(
    val estimate: Double,
    val low: Double,
    val high: Double,
    val pricePerSqm: Double,
    val verdict: PriceVerdict?,
    /** How far the asking price is from the estimate, in %; positive = above. */
    val differencePct: Double?,
    val disclaimer: String
)

/** More than this % below the estimate counts as good value. */
const val GOOD_VALUE_BELOW_PCT = 5.0

/**
 * [overvalued] is the API's verdict (more than 10% above the estimate, the rule the AI assessment
 * uses too); the app only adds "good value" for a price well below it.
 */
fun priceVerdict(gapPercent: Double, overvalued: Boolean): PriceVerdict = when {
    overvalued -> PriceVerdict.OVERPRICED
    gapPercent < -GOOD_VALUE_BELOW_PCT -> PriceVerdict.GOOD_VALUE
    else -> PriceVerdict.FAIR
}

/** The 26 counties AL-Core and the valuation model accept (AL-Core's County enum). */
object Counties {
    val names: List<String> = listOf(
        "Carlow", "Cavan", "Clare", "Cork", "Donegal", "Dublin", "Galway", "Kerry", "Kildare", "Kilkenny",
        "Laois", "Leitrim", "Limerick", "Longford", "Louth", "Mayo", "Meath", "Monaghan", "Offaly",
        "Roscommon", "Sligo", "Tipperary", "Waterford", "Westmeath", "Wexford", "Wicklow"
    )
}

// ---------- Broker chat (AL-Core /api/v1/conversations) ----------

/** Roles AL-Core gives staff; used for the chat header. */
object StaffRole {
    const val BROKER = "mortgage_broker"
    const val BANK_OFFICER = "underwriting_bank_officer"

    fun title(role: String?, withOfficer: Boolean): String = when (role) {
        BROKER -> "Mortgage broker"
        BANK_OFFICER -> "Bank officer"
        else -> if (withOfficer) "Bank officer" else "Mortgage broker"
    }
}

/** A borrower's conversation about one application, with its broker or bank officer. */
data class Conversation(
    val id: String,
    val loanApplicationId: String,
    /** The broker's / officer's name, when their profile has one. */
    val interlocutorName: String?,
    val interlocutorRole: String?
)

data class ChatMessage(
    val id: String,
    val text: String,
    val fromUser: Boolean,
    val timestamp: Long
)

/** Longest message AL-Core accepts. */
const val MAX_CHAT_MESSAGE_LENGTH = 2000

// ---------- Payments ----------

/** AL-Core's payment statuses; only Stripe's webhook moves a payment past PENDING. */
enum class PaymentStatus(val apiValue: String, val label: String) {
    PENDING("pending", "Pending"),
    SUCCEEDED("succeeded", "Paid"),
    FAILED("failed", "Failed"),
    REFUNDED("refunded", "Refunded");

    companion object {
        fun fromApi(value: String): PaymentStatus = entries.firstOrNull { it.apiValue == value } ?: PENDING
    }
}

/** One payment from AL-Core (/api/v1/payments). */
data class PaymentRecord(
    val id: String,
    val loanApplicationId: String,
    val kind: PaymentKind,
    val amountEur: Double,
    val status: PaymentStatus,
    val cardBrand: String?,
    val cardLast4: String?,
    val receiptUrl: String?,
    val failureReason: String?,
    val createdAt: Long,
    val paidAt: Long?
)

/** A started payment and what Stripe's PaymentSheet needs to take it (never a secret key). */
data class PaymentCheckout(
    val payment: PaymentRecord,
    val publishableKey: String,
    val clientSecret: String,
    val merchantDisplayName: String
)

// ---------- Support (AL-Core /api/v1/support-tickets) & reviews (/api/v1/reviews) ----------

/**
 * Topics on the Support form. [apiValue] is AL-Core's ticket category; only [APPLICATION]
 * is tied to one of the borrower's applications. [autoReply] is general guidance shown by the app.
 */
enum class SupportTopic(val label: String, val apiValue: String, val autoReply: String) {
    APPLICATION(
        "Loan application", "loan_application",
        "You can follow every stage of your application on the Application tab. A lending specialist will reply within 1 working day."
    ),
    PAYMENTS(
        "Payments & fees", "payment",
        "Payments made in the app appear under Payments in the More tab. If a charge looks wrong, our billing team will review it within 2 working days."
    ),
    PROPERTY(
        "Property valuation", "other",
        "Valuations are estimates, not formal appraisals. A fast-track appraisal can be requested from Payments in the More tab."
    ),
    ACCOUNT(
        "Account & login", "account",
        "If you can't sign in, try resetting your password. Our team will follow up within 1 working day."
    ),
    TECHNICAL(
        "Problem with the app", "technical",
        "Thanks for reporting it. Our team will look into the problem and follow up within 1 working day."
    ),
    OTHER(
        "Something else", "other",
        "We've logged your request and a member of the team will reply soon."
    );

    val needsApplication: Boolean get() = this == APPLICATION
}

/** Longest ticket description AL-Core accepts (subject and message are sent together). */
const val MAX_SUPPORT_DESCRIPTION = 1000

/** Shortest support message the app sends, so support has something to work with. */
const val MIN_SUPPORT_MESSAGE = 10

/** What is wrong with a support ticket's subject, or null when it is fine. */
fun supportSubjectError(subject: String): String? = if (subject.isBlank()) "Enter a subject" else null

/** What is wrong with a support message, or null when it is fine. [length] counts the subject too. */
fun supportMessageError(message: String, length: Int): String? = when {
    message.isBlank() -> "Enter a message"
    message.trim().length < MIN_SUPPORT_MESSAGE -> "Add a little more detail (at least $MIN_SUPPORT_MESSAGE characters)"
    length > MAX_SUPPORT_DESCRIPTION ->
        "Too long: the subject and message can have $MAX_SUPPORT_DESCRIPTION characters in total"
    else -> null
}

/** Longest review comment AL-Core accepts. */
const val MAX_REVIEW_COMMENT = 256

data class SupportTicket(
    val id: String,
    val topic: SupportTopic,
    val subject: String,
    /** Name of the application it is about (loan application topic only). */
    val applicationLabel: String?,
    val status: String,
    val createdAt: Long
) {
    /** Short reference for the confirmation, e.g. "#A1B2C3". */
    val ref: String get() = "#" + id.takeLast(6).uppercase()
}

data class Review(val id: String, val rating: Int, val comment: String?, val createdAt: Long)
