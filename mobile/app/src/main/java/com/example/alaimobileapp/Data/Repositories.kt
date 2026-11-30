package com.example.alaimobileapp.Data

import com.example.alaimobileapp.LoginRegister.AuthRepository
import com.example.alaimobileapp.LoginRegister.AuthViewRepository
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.roundToInt

/**
 * Single place where the app's services are created.
 * Real (Firebase Auth + AL-Core): auth and loan applications.
 * Still stand-ins: valuation (ML endpoint), broker chat, payments (Stripe) and feedback.
 */
object AppContainer {
    // lazy: Firebase is initialised in ALApplication.onCreate, before first use
    val auth: AuthRepository by lazy { AuthViewRepository() }
    val loans: LoanRepository by lazy { ApiLoanRepository() }
    val valuation: ValuationService = FakeValuationService()
    val broker: BrokerRepository = FakeBrokerRepository()
    val payments: PaymentService = FakePaymentService()
    val feedback: FeedbackRepository = FakeFeedbackRepository()

    fun signOut() {
        auth.signOut()
        loans.clear()
        broker.clear()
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
    /** Payments are still fake: this only marks the fee as paid on this phone. */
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

    // Fake payments: application id -> fees paid on this phone
    private val paid = MutableStateFlow<Map<String, Set<PaymentKind>>>(emptyMap())

    override suspend fun refresh(): Result<Unit> = runApi(
        onError = { message -> _state.update { it.copy(loading = false, error = message) } }
    ) {
        _state.update { it.copy(loading = true, error = null) }
        val list = api.listLoanApplications(idToken())
        _state.update { it.copy(applications = list.map(::withPayments), loading = false, loaded = true) }
    }

    override suspend fun submit(application: NewLoanApplication): Result<LoanApplicationData> = runApi {
        val created = withPayments(api.submitLoanApplication(idToken(), application))
        // newest first, like the API's list
        _state.update { s ->
            s.copy(applications = listOf(created) + s.applications.filter { it.id != created.id }, selectedId = created.id)
        }
        _draft.value = null
        created
    }

    override suspend fun withdraw(id: String): Result<LoanApplicationData> = runApi {
        val updated = withPayments(api.withdrawLoanApplication(idToken(), id))
        replace(updated)
        updated
    }

    override fun select(id: String) {
        _state.update { it.copy(selectedId = id) }
    }

    override fun markPaid(id: String, kind: PaymentKind) {
        paid.update { it + (id to (it[id].orEmpty() + kind)) }
        _state.update { s -> s.copy(applications = s.applications.map(::withPayments)) }
    }

    override fun setDraftProperty(property: PropertySpec?) {
        _draft.value = property
    }

    override fun clear() {
        _state.value = LoansState()
        _draft.value = null
        paid.value = emptyMap()
    }

    private fun replace(application: LoanApplicationData) {
        _state.update { s -> s.copy(applications = s.applications.map { if (it.id == application.id) application else it }) }
    }

    private fun withPayments(app: LoanApplicationData): LoanApplicationData {
        val fees = paid.value[app.id].orEmpty()
        return app.copy(
            verificationFeePaid = PaymentKind.VERIFICATION_FEE in fees,
            fastTrackPaid = PaymentKind.FAST_TRACK in fees
        )
    }

    private suspend fun idToken(): String {
        val user = auth.currentUser ?: throw AlCoreException(401, "Please sign in again.")
        return user.getIdToken(false).await().token ?: throw AlCoreException(401, "Please sign in again.")
    }

    /** Runs an AL-Core call; errors become a failed Result with a message fit for the screen. */
    private suspend fun <T> runApi(onError: (String) -> Unit = {}, block: suspend () -> T): Result<T> = try {
        Result.success(block())
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        val message = (e as? AlCoreException)?.message ?: "Something went wrong. Please try again."
        onError(message)
        Result.failure(Exception(message, e))
    }
}

// ---------- Valuation (ML model) ----------

interface ValuationService {
    suspend fun estimate(spec: PropertySpec): ValuationResult
}

/**
 * Formula-based stand-in for the ML valuation model.
 * TODO: replace with an HTTP call to the real model endpoint.
 */
class FakeValuationService : ValuationService {
    override suspend fun estimate(spec: PropertySpec): ValuationResult {
        delay(900)
        val base = Counties.perSqm[spec.county] ?: 2500.0
        val bedroomFactor = 1.0 + 0.02 * (spec.bedrooms - 3)
        val perSqm = base * spec.type.factor * (spec.ber?.factor ?: 1.0) * bedroomFactor
        val estimate = (perSqm * spec.sqm / 1000.0).roundToInt() * 1000.0

        var verdict: PriceVerdict? = null
        var diff: Double? = null
        val asking = spec.askingPrice
        if (asking != null && asking > 0 && estimate > 0) {
            val d = (asking - estimate) / estimate * 100.0
            diff = d
            verdict = when {
                d < -5.0 -> PriceVerdict.GOOD_VALUE
                d <= 7.0 -> PriceVerdict.FAIR
                else -> PriceVerdict.OVERPRICED
            }
        }
        return ValuationResult(
            estimate = estimate,
            low = (estimate * 0.92 / 1000.0).roundToInt() * 1000.0,
            high = (estimate * 1.08 / 1000.0).roundToInt() * 1000.0,
            pricePerSqm = if (spec.sqm > 0) estimate / spec.sqm else 0.0,
            verdict = verdict,
            differencePct = diff
        )
    }
}

// ---------- Broker chat ----------

interface BrokerRepository {
    val broker: Broker
    val messages: StateFlow<List<ChatMessage>>
    val brokerTyping: StateFlow<Boolean>
    fun send(text: String)
    fun clear()
}

/** TODO: replace with Firestore (or similar) chat between borrower and the assigned broker. */
class FakeBrokerRepository : BrokerRepository {
    override val broker = Broker("Aoife Murphy", "Mortgage broker")

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val ids = AtomicLong(0)

    private val _messages = MutableStateFlow(listOf(welcome()))
    override val messages: StateFlow<List<ChatMessage>> = _messages.asStateFlow()

    private val _typing = MutableStateFlow(false)
    override val brokerTyping: StateFlow<Boolean> = _typing.asStateFlow()

    private fun welcome() = ChatMessage(
        ids.incrementAndGet(),
        "Hi, I'm Aoife, your mortgage broker. Ask me anything about your application.",
        fromUser = false,
        timestamp = System.currentTimeMillis()
    )

    override fun send(text: String) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return
        _messages.update {
            it + ChatMessage(ids.incrementAndGet(), trimmed, true, System.currentTimeMillis())
        }
        scope.launch {
            _typing.value = true
            delay(1500)
            _messages.update {
                it + ChatMessage(ids.incrementAndGet(), replyFor(trimmed), false, System.currentTimeMillis())
            }
            _typing.value = false
        }
    }

    private fun replyFor(text: String): String {
        val t = text.lowercase()
        return when {
            "document" in t || "payslip" in t || "bank statement" in t ->
                "Please upload your last 3 payslips and 6 months of bank statements and I'll check them today."
            "rate" in t || "interest" in t ->
                "Rates depend on your LTV. At the moment I can see options from about 3.5% to 4.5% for your profile."
            "status" in t || "verification" in t || "when" in t ->
                "I can see your application on my side. The Status screen shows each stage as it completes."
            "property" in t || "valuation" in t || "price" in t ->
                "The Fair-Price Checker gives a quick estimate. For a formal valuation, request a fast-track appraisal."
            "hello" in t || "hi" == t || "hey" in t ->
                "Hello! How can I help with your mortgage today?"
            else ->
                "Thanks for your message. I'll look into that and get back to you shortly."
        }
    }

    override fun clear() {
        _messages.value = listOf(welcome())
        _typing.value = false
    }
}

// ---------- Payments (Stripe) ----------

interface PaymentService {
    val history: StateFlow<List<PaymentRecord>>
    suspend fun pay(kind: PaymentKind, card: PaymentCard): PaymentResult
    fun clear()
}

/**
 * Mimics Stripe test mode using Stripe's published test card numbers.
 * TODO: replace with Stripe PaymentSheet + a backend that creates PaymentIntents.
 */
class FakePaymentService : PaymentService {
    private val _history = MutableStateFlow<List<PaymentRecord>>(emptyList())
    override val history: StateFlow<List<PaymentRecord>> = _history.asStateFlow()

    private val successCards = setOf("4242424242424242", "5555555555554444", "4000056655665556")

    override suspend fun pay(kind: PaymentKind, card: PaymentCard): PaymentResult {
        delay(1200)
        val digits = card.number.filter { it.isDigit() }
        return when {
            digits in successCards -> {
                val record = PaymentRecord(
                    id = "pi_test_" + System.currentTimeMillis().toString().takeLast(8),
                    kind = kind,
                    amountEur = kind.amountEur,
                    timestamp = System.currentTimeMillis(),
                    last4 = digits.takeLast(4)
                )
                _history.update { listOf(record) + it }
                PaymentResult.Success(record)
            }
            digits == "4000000000000002" -> PaymentResult.Failure("Your card was declined.")
            digits == "4000000000009995" -> PaymentResult.Failure("Your card has insufficient funds.")
            else -> PaymentResult.Failure("Sandbox mode: use a Stripe test card, e.g. 4242 4242 4242 4242.")
        }
    }

    override fun clear() {
        _history.value = emptyList()
    }
}

// ---------- Support tickets & reviews ----------

interface FeedbackRepository {
    val tickets: StateFlow<List<SupportTicket>>
    val reviews: StateFlow<List<Review>>
    fun submitTicket(topic: SupportTopic, subject: String, message: String): SupportTicket
    fun submitReview(rating: Int, comment: String)
    fun clear()
}

/** TODO: replace with Firestore collections (or a helpdesk API). */
class FakeFeedbackRepository : FeedbackRepository {
    private val _tickets = MutableStateFlow<List<SupportTicket>>(emptyList())
    override val tickets: StateFlow<List<SupportTicket>> = _tickets.asStateFlow()

    private val _reviews = MutableStateFlow<List<Review>>(emptyList())
    override val reviews: StateFlow<List<Review>> = _reviews.asStateFlow()

    private val ids = AtomicLong(0)

    override fun submitTicket(topic: SupportTopic, subject: String, message: String): SupportTicket {
        val ticket = SupportTicket(
            ref = "ALM-" + (1000 + ids.incrementAndGet()),
            topic = topic,
            subject = subject.trim(),
            message = message.trim(),
            autoReply = topic.autoReply,
            createdAt = System.currentTimeMillis()
        )
        _tickets.update { listOf(ticket) + it }
        return ticket
    }

    override fun submitReview(rating: Int, comment: String) {
        _reviews.update {
            listOf(Review(ids.incrementAndGet(), rating.coerceIn(1, 5), comment.trim(), System.currentTimeMillis())) + it
        }
    }

    override fun clear() {
        _tickets.value = emptyList()
        _reviews.value = emptyList()
    }
}
