package com.example.alaimobileapp.Data

import com.example.alaimobileapp.LoginRegister.AuthRepository
import com.example.alaimobileapp.LoginRegister.AuthViewRepository
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.tasks.await

/**
 * Single place where the app's services are created.
 * Real (Firebase Auth + AL-Core): auth, loan applications, broker chat, support tickets, reviews,
 * payments (Stripe sandbox) and property valuation (the AI model), all through AL-Core.
 */
object AppContainer {
    // lazy: Firebase is initialised in ALApplication.onCreate, before first use
    val auth: AuthRepository by lazy { AuthViewRepository() }
    val loans: LoanRepository by lazy { ApiLoanRepository() }
    val chat: ChatRepository by lazy { ApiChatRepository() }
    val feedback: FeedbackRepository by lazy { ApiFeedbackRepository() }
    val payments: PaymentRepository by lazy { ApiPaymentRepository(onPaid = loans::markPaid) }
    val valuation: ValuationService by lazy { ApiValuationService() }

    fun signOut() {
        auth.signOut()
        loans.clear()
        payments.clear()
        feedback.clear()
    }
}

// ---------- Loans ----------

/** All of the borrower's applications, the one picked on the Application screen, and loading state. */
data class LoansState(
    val applications: List<LoanApplicationData> = emptyList(),
    val selectedId: String? = null,
    val loading: Boolean = false,
    /** Set when the last refresh failed. */
    val error: String? = null,
    /** True once the list has been fetched at least once since sign-in. */
    val loaded: Boolean = false
) {
    /** The picked application, or the first one if none was picked. */
    val selected: LoanApplicationData?
        get() = applications.firstOrNull { it.id == selectedId } ?: applications.firstOrNull()

    val hasApplications: Boolean get() = applications.isNotEmpty()
}

interface LoanRepository {
    val state: StateFlow<LoansState>
    /** The property picked in the Fair-Price Checker for the next application. */
    val draftProperty: StateFlow<PropertySpec?>
    /** Fetches the borrower's applications from AL-Core. */
    suspend fun refresh(): Result<Unit>
    /** Submits a new application; on success it is added to the list and selected. */
    suspend fun submit(application: NewLoanApplication): Result<LoanApplicationData>
    /** Withdraws (cancels) an open application. */
    suspend fun withdraw(id: String): Result<LoanApplicationData>
    fun select(id: String)
    /** Marks a fee as paid right away, while the next refresh confirms it from AL-Core. */
    fun markPaid(id: String, kind: PaymentKind)
    fun setDraftProperty(property: PropertySpec?)
    fun clear()
}

/** Loan applications stored by AL-Core (/api/v1/loan-applications), for the signed-in borrower. */
class ApiLoanRepository(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val api: AlCoreApi = AlCoreApi()
) : LoanRepository {
    private val _state = MutableStateFlow(LoansState())
    override val state: StateFlow<LoansState> = _state.asStateFlow()

    private val _draft = MutableStateFlow<PropertySpec?>(null)
    override val draftProperty: StateFlow<PropertySpec?> = _draft.asStateFlow()

    // Application id -> fees paid (succeeded payments in AL-Core)
    private val paid = MutableStateFlow<Map<String, Set<PaymentKind>>>(emptyMap())

    // Assessment id -> approval chance in %. A finished assessment never changes, so each is fetched once
    private val chances = MutableStateFlow<Map<String, Double>>(emptyMap())

    override suspend fun refresh(): Result<Unit> = runApi(
        onError = { message -> _state.update { it.copy(loading = false, error = message) } }
    ) {
        _state.update { it.copy(loading = true, error = null) }
        val token = idToken()
        val list = api.listLoanApplications(token)
        // Which fees are paid. Best effort: payments answer 503 until Stripe keys are set on the server
        runCatching { api.listPayments(token) }.getOrNull()?.let { payments ->
            paid.value = payments.filter { it.status == PaymentStatus.SUCCEEDED }
                .groupBy { it.loanApplicationId }
                .mapValues { (_, list) -> list.map { it.kind }.toSet() }
        }
        _state.update { it.copy(applications = list.map(::withDetails), loading = false, loaded = true) }
        loadApprovalChances(token, list)
    }

    /** Best effort: if this fails, the likelihood is shown as High / Medium / Low without a percentage. */
    private suspend fun loadApprovalChances(token: String, list: List<LoanApplicationData>) {
        list.filter { it.riskTier != null && it.assessmentId != null && it.assessmentId !in chances.value }
            .forEach { app ->
                val detail = try {
                    api.getLoanApplication(token, app.id)
                } catch (_: AlCoreException) {
                    return@forEach
                }
                val assessmentId = detail.assessmentId ?: return@forEach
                val chance = detail.approvalChancePercent ?: return@forEach
                chances.update { it + (assessmentId to chance) }
                _state.update { s -> s.copy(applications = s.applications.map(::withDetails)) }
            }
    }

    override suspend fun submit(application: NewLoanApplication): Result<LoanApplicationData> = runApi {
        val created = withDetails(api.submitLoanApplication(idToken(), application))
        // newest first, like the API's list
        _state.update { s ->
            s.copy(applications = listOf(created) + s.applications.filter { it.id != created.id }, selectedId = created.id)
        }
        _draft.value = null
        created
    }

    override suspend fun withdraw(id: String): Result<LoanApplicationData> = runApi {
        val updated = withDetails(api.withdrawLoanApplication(idToken(), id))
        replace(updated)
        updated
    }

    override fun select(id: String) {
        _state.update { it.copy(selectedId = id) }
    }

    override fun markPaid(id: String, kind: PaymentKind) {
        paid.update { it + (id to (it[id].orEmpty() + kind)) }
        _state.update { s -> s.copy(applications = s.applications.map(::withDetails)) }
    }

    override fun setDraftProperty(property: PropertySpec?) {
        _draft.value = property
    }

    override fun clear() {
        _state.value = LoansState()
        _draft.value = null
        paid.value = emptyMap()
        chances.value = emptyMap()
    }

    private fun replace(application: LoanApplicationData) {
        _state.update { s -> s.copy(applications = s.applications.map { if (it.id == application.id) application else it }) }
    }

    /** Adds what the list response leaves out: the fees paid and the AI's approval chance. */
    private fun withDetails(app: LoanApplicationData): LoanApplicationData {
        val fees = paid.value[app.id].orEmpty()
        return app.copy(
            verificationFeePaid = PaymentKind.VERIFICATION_FEE in fees,
            fastTrackPaid = PaymentKind.FAST_TRACK in fees,
            approvalChancePercent = app.assessmentId?.let { chances.value[it] }
        )
    }

    private suspend fun idToken(): String = auth.idToken()
}

/** The signed-in user's Firebase ID token, sent to AL-Core as the bearer token. */
internal suspend fun FirebaseAuth.idToken(): String {
    val user = currentUser ?: throw AlCoreException(401, "Please sign in again.")
    return user.getIdToken(false).await().token ?: throw AlCoreException(401, "Please sign in again.")
}

/** Runs an AL-Core call; errors become a failed Result with a message fit for the screen. */
internal suspend fun <T> runApi(onError: (String) -> Unit = {}, block: suspend () -> T): Result<T> = try {
    Result.success(block())
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    val message = (e as? AlCoreException)?.message ?: "Something went wrong. Please try again."
    onError(message)
    Result.failure(AlCoreFailure(message, (e as? AlCoreException)?.status ?: -1, e))
}

/** A failed AL-Core call: [message] is fit for the screen, [status] is the HTTP status (0 = unreachable). */
class AlCoreFailure(message: String, val status: Int, cause: Throwable?) : Exception(message, cause)

// ---------- Valuation (ML model) ----------

interface ValuationService {
    suspend fun estimate(spec: PropertySpec): ValuationResult
}

/** The AI valuation model, through AL-Core (POST /api/v1/valuations). Nothing is saved. */
class ApiValuationService(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val api: AlCoreApi = AlCoreApi()
) : ValuationService {
    override suspend fun estimate(spec: PropertySpec): ValuationResult = api.estimateValue(auth.idToken(), spec)
}

// ---------- Broker chat (AL-Core /api/v1/conversations) ----------

/**
 * Messages between the borrower and the broker (or bank officer) handling one application.
 * AL-Core has no push yet, so the chat screen polls [messages] while it is open.
 */
interface ChatRepository {
    /** Opens (or gets) the conversation about [loanApplicationId]; fails with status 409 if nobody is assigned. */
    suspend fun open(loanApplicationId: String, withOfficer: Boolean): Result<Conversation>
    /** The latest messages, oldest first. */
    suspend fun messages(conversationId: String): Result<List<ChatMessage>>
    suspend fun send(conversationId: String, text: String): Result<ChatMessage>
}

class ApiChatRepository(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val api: AlCoreApi = AlCoreApi()
) : ChatRepository {
    override suspend fun open(loanApplicationId: String, withOfficer: Boolean): Result<Conversation> = runApi {
        val token = auth.idToken()
        val opened = api.openConversation(token, loanApplicationId, withOfficer)
        // Opening does not say who the conversation is with; the inbox does
        val named = runCatching { api.listConversations(token) }.getOrNull()
            ?.firstOrNull { it.id == opened.id }
        named ?: opened
    }

    override suspend fun messages(conversationId: String): Result<List<ChatMessage>> = runApi {
        api.listMessages(auth.idToken(), conversationId)
    }

    override suspend fun send(conversationId: String, text: String): Result<ChatMessage> = runApi {
        api.sendMessage(auth.idToken(), conversationId, text.trim().take(MAX_CHAT_MESSAGE_LENGTH))
    }
}

// ---------- Payments (AL-Core /api/v1/payments, Stripe sandbox) ----------

/**
 * Fee payments. AL-Core creates a Stripe PaymentIntent; the card is taken by Stripe's PaymentSheet
 * on the phone (the app never sees card details); Stripe's webhook then tells AL-Core the outcome.
 */
interface PaymentRepository {
    /** The borrower's payments, newest first. */
    val history: StateFlow<List<PaymentRecord>>
    suspend fun refresh(): Result<Unit>
    /** Starts (or resumes) paying [kind] for an application: what the PaymentSheet needs. */
    suspend fun start(loanApplicationId: String, kind: PaymentKind): Result<PaymentCheckout>
    /**
     * After the sheet reports success: polls the payment until Stripe's webhook has settled it.
     * Returns the last state seen, which is still PENDING if the webhook did not arrive in time.
     */
    suspend fun awaitOutcome(paymentId: String): Result<PaymentRecord>
    fun clear()
}

class ApiPaymentRepository(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val api: AlCoreApi = AlCoreApi(),
    /** Called when a payment succeeds, so the application shows the fee as paid. */
    private val onPaid: (applicationId: String, kind: PaymentKind) -> Unit = { _, _ -> }
) : PaymentRepository {
    private val _history = MutableStateFlow<List<PaymentRecord>>(emptyList())
    override val history: StateFlow<List<PaymentRecord>> = _history.asStateFlow()

    override suspend fun refresh(): Result<Unit> = runApi {
        val payments = api.listPayments(auth.idToken())
        _history.value = payments
        // A payment Stripe confirmed late (after awaitOutcome gave up) unlocks what depends on it
        payments.filter { it.status == PaymentStatus.SUCCEEDED }.forEach { onPaid(it.loanApplicationId, it.kind) }
    }

    override suspend fun start(loanApplicationId: String, kind: PaymentKind): Result<PaymentCheckout> = runApi {
        val checkout = api.startPayment(auth.idToken(), loanApplicationId, kind)
        remember(checkout.payment)
        checkout
    }

    override suspend fun awaitOutcome(paymentId: String): Result<PaymentRecord> = runApi {
        var payment = api.getPayment(auth.idToken(), paymentId)
        var attempts = 0
        while (payment.status == PaymentStatus.PENDING && attempts < POLL_ATTEMPTS) {
            delay(POLL_MILLIS)
            payment = api.getPayment(auth.idToken(), paymentId)
            attempts++
        }
        remember(payment)
        if (payment.status == PaymentStatus.SUCCEEDED) onPaid(payment.loanApplicationId, payment.kind)
        payment
    }

    override fun clear() {
        _history.value = emptyList()
    }

    /** Adds or updates a payment in the history, newest first. */
    private fun remember(payment: PaymentRecord) {
        _history.update { list ->
            (listOf(payment) + list.filter { it.id != payment.id }).sortedByDescending { it.createdAt }
        }
    }

    private companion object {
        // The webhook usually lands within a second or two of the sheet closing
        const val POLL_MILLIS = 1_000L
        const val POLL_ATTEMPTS = 15
    }
}

// ---------- Support tickets & reviews (AL-Core) ----------

/**
 * Support tickets (POST /api/v1/support-tickets) and reviews (POST /api/v1/reviews).
 * AL-Core can't list them back yet, so [tickets] and [reviews] only hold what was sent since sign-in.
 */
interface FeedbackRepository {
    val tickets: StateFlow<List<SupportTicket>>
    val reviews: StateFlow<List<Review>>
    /** [application] is required for the loan application topic and ignored for the others. */
    suspend fun submitTicket(
        topic: SupportTopic,
        subject: String,
        message: String,
        application: LoanApplicationData?
    ): Result<SupportTicket>
    suspend fun submitReview(rating: Int, comment: String): Result<Review>
    fun clear()
}

class ApiFeedbackRepository(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
    private val api: AlCoreApi = AlCoreApi()
) : FeedbackRepository {
    private val _tickets = MutableStateFlow<List<SupportTicket>>(emptyList())
    override val tickets: StateFlow<List<SupportTicket>> = _tickets.asStateFlow()

    private val _reviews = MutableStateFlow<List<Review>>(emptyList())
    override val reviews: StateFlow<List<Review>> = _reviews.asStateFlow()

    override suspend fun submitTicket(
        topic: SupportTopic,
        subject: String,
        message: String,
        application: LoanApplicationData?
    ): Result<SupportTicket> = runApi {
        val about = if (topic.needsApplication) {
            application ?: throw AlCoreException(422, "Choose the application this is about.")
        } else null
        val response = api.submitSupportTicket(
            auth.idToken(),
            category = topic.apiValue,
            description = describe(topic, subject, message),
            loanApplicationId = about?.id
        )
        val ticket = SupportTicket(
            id = response.id,
            topic = topic,
            subject = subject.trim(),
            applicationLabel = about?.displayName,
            status = response.status,
            createdAt = response.createdAt
        )
        _tickets.update { listOf(ticket) + it }
        ticket
    }

    override suspend fun submitReview(rating: Int, comment: String): Result<Review> = runApi {
        val review = api.submitReview(
            auth.idToken(),
            rating.coerceIn(1, 5),
            comment.trim().take(MAX_REVIEW_COMMENT).ifBlank { null }
        )
        _reviews.update { listOf(review) + it }
        review
    }

    override fun clear() {
        _tickets.value = emptyList()
        _reviews.value = emptyList()
    }

    companion object {
        /**
         * AL-Core tickets have one description and no subject: the subject goes on the first line.
         * Topics that share a category (property valuation -> other) are named so support can tell them apart.
         */
        fun describe(topic: SupportTopic, subject: String, message: String): String {
            val prefix = if (topic == SupportTopic.PROPERTY) "[${topic.label}] " else ""
            return "$prefix${subject.trim()}\n\n${message.trim()}".take(MAX_SUPPORT_DESCRIPTION)
        }
    }
}
