package com.example.alaimobileapp.LoanAndCheckers

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.alaimobileapp.Data.AlCoreException
import com.example.alaimobileapp.Data.AppContainer
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.NewLoanApplication
import com.example.alaimobileapp.Data.PropertySpec
import com.example.alaimobileapp.Data.ValuationResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Sending something to AL-Core (submit or withdraw): in progress, or the error it ended with. */
data class LoanActionState(val busy: Boolean = false, val error: String? = null)

class LoanViewModel : ViewModel() {
    private val repo = AppContainer.loans
    val loans = repo.state
    val draftProperty = repo.draftProperty

    private val _action = MutableStateFlow(LoanActionState())
    val action: StateFlow<LoanActionState> = _action.asStateFlow()

    fun refresh() {
        viewModelScope.launch { repo.refresh() }
    }

    fun select(id: String) = repo.select(id)

    fun submit(application: NewLoanApplication, onSuccess: (LoanApplicationData) -> Unit) = run(onSuccess) {
        repo.submit(application)
    }

    fun withdraw(id: String) = run({}) { repo.withdraw(id) }

    fun clearActionError() = _action.update { it.copy(error = null) }

    private fun run(onSuccess: (LoanApplicationData) -> Unit, block: suspend () -> Result<LoanApplicationData>) {
        if (_action.value.busy) return
        viewModelScope.launch {
            _action.value = LoanActionState(busy = true)
            block()
                .onSuccess { _action.value = LoanActionState(); onSuccess(it) }
                .onFailure { _action.value = LoanActionState(error = it.message) }
        }
    }
}

data class PropertyUiState(
    val loading: Boolean = false,
    val result: ValuationResult? = null,
    val error: String? = null
)

class PropertyViewModel : ViewModel() {
    private val service = AppContainer.valuation
    val draftProperty = AppContainer.loans.draftProperty

    private val _state = MutableStateFlow(PropertyUiState())
    val state: StateFlow<PropertyUiState> = _state.asStateFlow()

    fun check(spec: PropertySpec) {
        viewModelScope.launch {
            _state.value = PropertyUiState(loading = true)
            try {
                _state.value = PropertyUiState(result = service.estimate(spec))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // AL-Core's message, e.g. the model is unavailable or a detail was not accepted
                _state.value = PropertyUiState(error = (e as? AlCoreException)?.message ?: "Couldn't get a valuation. Please try again.")
            }
        }
    }

    /** Back from the valuation to the form. */
    fun clearResult() {
        _state.value = PropertyUiState()
    }

    /** The property becomes step 1 of the next loan application. */
    fun useForApplication(property: PropertySpec) = AppContainer.loans.setDraftProperty(property)
}
