package com.example.alaimobileapp.LoginRegister

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.BackArrow
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.PasswordField
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Data.AppContainer

internal fun goHomeAfterAuth(navController: NavHostController) {
    val route = if (AppContainer.loans.state.value.hasApplications) "HomeScreenWithApplication"
    else "HomeScreenNoApplication"
    navController.navigate(route) {
        popUpTo("LoginRegister") { inclusive = true }
    }
}

@Composable
fun Login(navController: NavHostController, viewModel: AuthViewModel = viewModel()) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    val state by viewModel.state.collectAsState()
    val context = LocalContext.current
    val onSuccess = { goHomeAfterAuth(navController) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        BackArrow { navController.popBackStack() }
        ScreenHeader("Welcome back", "Log in to continue", Modifier.padding(bottom = 8.dp))

        OutlinedTextField(
            value = email,
            onValueChange = { email = it; viewModel.clearError() },
            label = { Text("Email") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth()
        )
        PasswordField("Password", password, { password = it; viewModel.clearError() })

        ErrorText(state.error, Modifier.fillMaxWidth())

        Button(
            onClick = { viewModel.login(email, password, onSuccess) },
            enabled = !state.loading,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(if (state.loading) "Logging in..." else "Log in")
        }
        OrDivider()
        OutlinedButton(
            onClick = { viewModel.googleSignIn(context, onSuccess) },
            enabled = !state.loading,
            modifier = Modifier.fillMaxWidth()
        ) {
            Text("Continue with Google")
        }

        TextButton(onClick = { navController.navigate("Register") }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
            Text("New here? Create an account")
        }
    }
}

@Composable
internal fun OrDivider() {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        HorizontalDivider(Modifier.weight(1f))
        Text("or", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        HorizontalDivider(Modifier.weight(1f))
    }
}
