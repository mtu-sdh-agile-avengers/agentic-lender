package com.example.alaimobileapp.HomeScreen

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.alaimobileapp.Data.AppContainer
import kotlinx.coroutines.launch

class HomeViewModel : ViewModel() {
    val user = AppContainer.auth.currentUser
    val loans = AppContainer.loans.state

    fun refresh() {
        viewModelScope.launch { AppContainer.loans.refresh() }
    }

    fun select(id: String) = AppContainer.loans.select(id)
}
