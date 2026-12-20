package com.example.alaimobileapp.AdditionalFunctions

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.alaimobileapp.Data.AlCoreFailure
import com.example.alaimobileapp.Data.AppContainer
import com.example.alaimobileapp.Data.ChatMessage
import com.example.alaimobileapp.Data.Conversation
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.PaymentCheckout
import com.example.alaimobileapp.Data.PaymentKind
import com.example.alaimobileapp.Data.PaymentRecord
import com.example.alaimobileapp.Data.PaymentStatus
import com.example.alaimobileapp.Data.SupportTicket
import com.example.alaimobileapp.Data.SupportTopic
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** What the chat screen shows for the chosen application. */
data class ChatUiState(
    val applicationId: String? = null,
    val withOfficer: Boolean = false,
    val conversation: Conversation? = null,
    val messages: List<ChatMessage> = emptyList(),
    /** Opening the conversation / first load. */
    val loading: Boolean = false,
    val sending: Boolean = false,
    /** Nobody (broker or officer) is assigned to the application yet. */
    val noStaff: Boolean = false,
    val error: String? = null
)

class BrokerViewModel : ViewModel() {
    private val chat = AppContainer.chat
    private val loans = AppContainer.loans
    val loansState = loans.state

    private val _state = MutableStateFlow(ChatUiState())
    val state: StateFlow<ChatUiState> = _state.asStateFlow()

    fun refreshApplications() {
        viewModelScope.launch { loans.refresh() }
    }

    /**
     * Shows the conversation about [applicationId] with its broker (or bank officer).
     * [force] re-checks the application first, e.g. after "Check again".
     */
    fun open(applicationId: String, withOfficer: Boolean = false, force: Boolean = false) {
        val s = _state.value
        if (!force && s.applicationId == applicationId && s.withOfficer == withOfficer) return
        loans.select(applicationId)
        _state.value = ChatUiState(applicationId = applicationId, withOfficer = withOfficer, loading = true)
        viewModelScope.launch {
            fun staffOf() = loans.state.value.applications.firstOrNull { it.id == applicationId }
                ?.let { if (withOfficer) it.bankOfficerId else it.brokerId }
            val known = loans.state.value.applications.any { it.id == applicationId }
            // A broker may have claimed the application since the list was loaded: re-check before saying "nobody yet"
            if (force || (known && staffOf() == null)) loans.refresh()
            val app = loans.state.value.applications.firstOrNull { it.id == applicationId }
            if (app != null && staffOf() == null) {
                update(applicationId, withOfficer) { it.copy(loading = false, noStaff = true) }
                return@launch
            }
            chat.open(applicationId, withOfficer)
                .onSuccess { conversation ->
                    update(applicationId, withOfficer) { it.copy(conversation = conversation) }
                    loadMessages(conversation.id)
                    update(applicationId, withOfficer) { it.copy(loading = false) }
                }
                .onFailure { e ->
                    val noStaff = (e as? AlCoreFailure)?.status == 409
                    update(applicationId, withOfficer) {
                        it.copy(loading = false, noStaff = noStaff, error = if (noStaff) null else e.message)
                    }
                }
        }
    }

    /** Fetches new messages; the screen calls this every few seconds while it is open. */
    suspend fun poll() {
        val id = _state.value.conversation?.id ?: return
        loadMessages(id)
    }

    /** Sends [text]; [onSent] runs only once it is delivered, so the draft is kept on failure. */
    fun send(text: String, onSent: () -> Unit) {
        val conversation = _state.value.conversation ?: return
        val trimmed = text.trim()
        if (trimmed.isEmpty() || _state.value.sending) return
        _state.update { it.copy(sending = true, error = null) }
        viewModelScope.launch {
            chat.send(conversation.id, trimmed)
                .onSuccess { message ->
                    _state.update { s ->
                        if (s.conversation?.id != conversation.id) s
                        else s.copy(sending = false, messages = s.messages.filter { it.id != message.id } + message)
                    }
                    onSent()
                }
                .onFailure { e -> _state.update { it.copy(sending = false, error = e.message) } }
        }
    }

    private suspend fun loadMessages(conversationId: String) {
        chat.messages(conversationId)
            .onSuccess { messages ->
                _state.update { s ->
                    if (s.conversation?.id == conversationId) s.copy(messages = messages, error = null) else s
                }
            }
            .onFailure { e ->
                _state.update { s -> if (s.conversation?.id == conversationId) s.copy(error = e.message) else s }
            }
    }

    /** Applies [change] only if the user is still looking at the same conversation. */
    private fun update(applicationId: String, withOfficer: Boolean, change: (ChatUiState) -> ChatUiState) {
        _state.update { s -> if (s.applicationId == applicationId && s.withOfficer == withOfficer) change(s) else s }
    }
}

data class PaymentUiState(
    /** Asking AL-Core to start the payment. */
    val starting: Boolean = false,
    /** Ready for Stripe's PaymentSheet; the screen presents it, then calls [PaymentViewModel.sheetPresented]. */
    val checkout: PaymentCheckout? = null,
    /** The payment being paid in the sheet. */
    val inProgress: PaymentRecord? = null,
    /** The sheet said "paid": waiting for Stripe's webhook to confirm it to AL-Core. */
    val confirming: Boolean = false,
    /** The confirmed outcome (succeeded, failed, or still pending if the webhook was slow). */
    val outcome: PaymentRecord? = null,
    val notice: String? = null,
    val error: String? = null
) {
    val busy: Boolean get() = starting || checkout != null || inProgress != null || confirming
}

class PaymentViewModel : ViewModel() {
    private val loans = AppContainer.loans
    private val payments = AppContainer.payments

    val loansState = loans.state
    val history = payments.history

    private val _state = MutableStateFlow(PaymentUiState())
    val state: StateFlow<PaymentUiState> = _state.asStateFlow()

    private val _historyError = MutableStateFlow<String?>(null)
    val historyError: StateFlow<String?> = _historyError.asStateFlow()

    fun refresh() {
        viewModelScope.launch {
            payments.refresh()
                .onSuccess { _historyError.value = null }
                .onFailure { _historyError.value = it.message }
        }
    }

    /** Pays for another application; not while a payment is under way. */
    fun select(applicationId: String) {
        if (_state.value.busy) return
        loans.select(applicationId)
        dismissResult()
    }

    /** Starts paying [kind] for the application selected on the Application screen. */
    fun pay(kind: PaymentKind) {
        val application = loans.state.value.selected ?: return
        if (_state.value.busy || application.needsApplicationFeeFirst(kind)) return
        _state.value = PaymentUiState(starting = true)
        viewModelScope.launch {
            payments.start(application.id, kind)
                .onSuccess { checkout -> _state.value = PaymentUiState(checkout = checkout, inProgress = checkout.payment) }
                .onFailure { e ->
                    _state.value = PaymentUiState(error = e.message)
                    // 409: already paid (e.g. on another device): show it as paid
                    if ((e as? AlCoreFailure)?.status == 409) loans.refresh()
                }
        }
    }

    /** The screen has opened the sheet for [PaymentUiState.checkout]. */
    fun sheetPresented() {
        _state.update { it.copy(checkout = null) }
    }

    /** The sheet says the card was accepted: wait for AL-Core to hear it from Stripe. */
    fun sheetCompleted() {
        val payment = _state.value.inProgress ?: return
        _state.value = PaymentUiState(confirming = true)
        viewModelScope.launch {
            withContext(NonCancellable) { payments.awaitOutcome(payment.id) }
                .onSuccess { record ->
                    _state.value = when (record.status) {
                        PaymentStatus.PENDING -> PaymentUiState(
                            outcome = record,
                            notice = "Stripe accepted the payment, but the server has not confirmed it yet. " +
                                "It will show as paid once it does."
                        )
                        else -> PaymentUiState(outcome = record)
                    }
                }
                .onFailure { e -> _state.value = PaymentUiState(error = e.message) }
        }
    }

    fun sheetCanceled() {
        _state.value = PaymentUiState(notice = "Payment cancelled. Nothing was charged.")
        refresh() // a card may have been declined before the sheet was closed
    }

    fun sheetFailed(message: String?) {
        _state.value = PaymentUiState(error = message ?: "The payment did not go through. Please try again.")
        refresh()
    }

    fun dismissResult() {
        _state.value = PaymentUiState()
    }
}

class SupportViewModel : ViewModel() {
    private val repo = AppContainer.feedback
    private val loans = AppContainer.loans
    val tickets = repo.tickets
    val loansState = loans.state

    private val _lastTicket = MutableStateFlow<SupportTicket?>(null)
    val lastTicket: StateFlow<SupportTicket?> = _lastTicket.asStateFlow()

    private val _sending = MutableStateFlow(false)
    val sending: StateFlow<Boolean> = _sending.asStateFlow()

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()

    /** Loads the applications for the "which application?" picker. */
    fun loadApplications() {
        if (!loans.state.value.loaded) viewModelScope.launch { loans.refresh() }
    }

    /** [onSent] runs only once the ticket is stored, so the form is kept on failure. */
    fun submit(
        topic: SupportTopic,
        subject: String,
        message: String,
        application: LoanApplicationData?,
        onSent: () -> Unit
    ) {
        if (_sending.value) return
        _sending.value = true
        _error.value = null
        viewModelScope.launch {
            repo.submitTicket(topic, subject, message, application)
                .onSuccess {
                    _lastTicket.value = it
                    onSent()
                }
                .onFailure { _error.value = it.message }
            _sending.value = false
        }
    }

    fun dismissConfirmation() {
        _lastTicket.value = null
    }
}

class ReviewViewModel : ViewModel() {
    private val repo = AppContainer.feedback
    val reviews = repo.reviews

    private val _submitted = MutableStateFlow(false)
    val submitted: StateFlow<Boolean> = _submitted.asStateFlow()

    private val _sending = MutableStateFlow(false)
    val sending: StateFlow<Boolean> = _sending.asStateFlow()

    private val _error = MutableStateFlow<String?>(null)
    val error: StateFlow<String?> = _error.asStateFlow()

    /** [onSent] runs only once the review is stored, so the form is kept on failure. */
    fun submit(rating: Int, comment: String, onSent: () -> Unit) {
        if (_sending.value) return
        _sending.value = true
        _error.value = null
        viewModelScope.launch {
            repo.submitReview(rating, comment)
                .onSuccess {
                    _submitted.value = true
                    onSent()
                }
                .onFailure { _error.value = it.message }
            _sending.value = false
        }
    }

    fun reset() {
        _submitted.value = false
    }
}
