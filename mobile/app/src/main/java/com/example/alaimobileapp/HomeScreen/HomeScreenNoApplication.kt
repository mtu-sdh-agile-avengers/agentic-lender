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
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ActionRow
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.HighlightCaption
import com.example.alaimobileapp.Common.HighlightCard
import com.example.alaimobileapp.R

/** Home until the borrower has an application: how to start one, and tools to explore first. */
@Composable
fun HomeScreenNoApplication(navController: NavHostController, viewModel: HomeViewModel = viewModel()) {
    val user by viewModel.user.collectAsState()
    val loans by viewModel.loans.collectAsState()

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
        HomeHeader(user?.name) { navController.navigate("More") }

        if (loans.loading && !loans.loaded) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        loans.error?.let { error ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                ErrorText(error, Modifier.weight(1f))
                TextButton(onClick = viewModel::refresh) { Text("Retry") }
            }
        }

        HighlightCard {
            HighlightCaption("Get started")
            Text("Apply for your mortgage", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Column(Modifier.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("Check the property", "Add your finances", "Get your AI assessment").forEachIndexed { index, step ->
                    Text("${index + 1}.  $step", style = MaterialTheme.typography.bodyLarge)
                }
            }
            Button(
                onClick = { navController.navigate("PropertyPriceChecker") },
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.onSecondary,
                    contentColor = MaterialTheme.colorScheme.secondary
                ),
                modifier = Modifier.fillMaxWidth()
            ) { Text("Check a property") }
        }

        Text("Just exploring?", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Card(Modifier.fillMaxWidth()) {
            ActionRow(painterResource(R.drawable.ic_calculate), "Plan my budget", "See what you could borrow") {
                navController.navigate("BorrowAmountEstimator")
            }
            ActionRow(painterResource(R.drawable.ic_help), "Get support", "Find answers or send us a message") {
                navController.navigate("Support")
            }
        }
    }
}
