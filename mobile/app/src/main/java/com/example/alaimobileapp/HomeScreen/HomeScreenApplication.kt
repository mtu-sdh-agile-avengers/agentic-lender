package com.example.alaimobileapp.HomeScreen

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.RiskTier

/** Home when the borrower has at least one application: one card per application. */
@Composable
fun HomeScreenApplication(navController: NavHostController, viewModel: HomeViewModel = viewModel()) {
    val user by viewModel.user.collectAsState()
    val loans by viewModel.loans.collectAsState()
    val firstName = user?.name?.substringBefore(' ') ?: ""
    val count = loans.applications.size

    // Fresh statuses each time Home opens (the AI and underwriters change them on the server)
    LaunchedEffect(Unit) { viewModel.refresh() }
    // e.g. the only application was withdrawn elsewhere: switch to the "no application" Home
    LaunchedEffect(loans.loaded, loans.hasApplications) {
        if (loans.loaded && !loans.hasApplications && loans.error == null) {
            navController.navigate("HomeScreenNoApplication") {
                popUpTo(navController.graph.id) { inclusive = true }
            }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            ScreenHeader("Hello, $firstName", "Let's make a plan.")
            Spacer(Modifier.height(8.dp))
        }

        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                Text(
                    "Your applications",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    "$count total",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        if (loans.loading && !loans.loaded) {
            item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        }
        loans.error?.let { error ->
            item {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ErrorText(error, Modifier.weight(1f))
                    TextButton(onClick = viewModel::refresh) { Text("Retry") }
                }
            }
        }

        items(loans.applications, key = { it.id }) { app ->
            ApplicationCard(app) {
                viewModel.select(app.id)
                navController.navigate("Status")
            }
        }

        item {
            // Applications start with the property
            OutlinedButton(
                onClick = { navController.navigate("PropertyPriceChecker") },
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text("New application")
            }
        }

        item {
            QuickActionsSection(navController, hasApplications = true, modifier = Modifier.padding(top = 8.dp))
        }
    }
}

/** Loan name and approval likelihood; tapping opens it on the Application screen. */
@Composable
private fun ApplicationCard(app: LoanApplicationData, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val likelihoodColor = when (app.riskTier) {
        RiskTier.LOW -> colors.primary
        RiskTier.MEDIUM -> Color(0xFFB45309) // amber
        RiskTier.HIGH -> colors.error
        null -> colors.onSurfaceVariant
    }
    Card(
        onClick = onClick,
        shape = MaterialTheme.shapes.large,
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(Modifier.padding(20.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    app.displayName,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    "Approval likelihood",
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.onSurfaceVariant
                )
                Text(
                    app.approvalLikelihood ?: if (app.isOpen) "Pending AI assessment" else "Not assessed",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = likelihoodColor
                )
                Text(
                    app.statusTitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.onSurfaceVariant
                )
            }
            Spacer(Modifier.width(12.dp))
            Icon(
                Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = "Open ${app.displayName}",
                tint = colors.onSurfaceVariant
            )
        }
    }
}
