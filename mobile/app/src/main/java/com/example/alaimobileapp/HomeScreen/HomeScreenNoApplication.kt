package com.example.alaimobileapp.HomeScreen

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.ScreenHeader

@Composable
fun HomeScreenNoApplication(navController: NavHostController, viewModel: HomeViewModel = viewModel()) {
    val user by viewModel.user.collectAsState()
    val loans by viewModel.loans.collectAsState()
    val firstName = user?.name?.substringBefore(' ') ?: ""

    LaunchedEffect(Unit) { viewModel.refresh() }
    // Applications found on the server (e.g. after a failed first load): show the list instead
    LaunchedEffect(loans.hasApplications) {
        if (loans.hasApplications) {
            navController.navigate("HomeScreenWithApplication") {
                popUpTo(navController.graph.id) { inclusive = true }
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        ScreenHeader("Hello, $firstName", "Let's get you started with your mortgage.")

        if (loans.loading && !loans.loaded) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        loans.error?.let { error ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                ErrorText(error, Modifier.weight(1f))
                TextButton(onClick = viewModel::refresh) { Text("Retry") }
            }
        }

        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("No application yet", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Text(
                    "Start with the property you want to buy: check its fair price, then use it for your " +
                        "application to see your loan-to-value, debt-to-income and approval likelihood.",
                    style = MaterialTheme.typography.bodyMedium
                )
                Button(onClick = { navController.navigate("PropertyPriceChecker") }, modifier = Modifier.fillMaxWidth()) {
                    Text("Start loan application")
                }
            }
        }

        QuickActionsSection(navController, hasApplications = false)
    }
}
