package com.example.alaimobileapp.HomeScreen

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.Avatar
import com.example.alaimobileapp.Common.ChanceRing
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.STAGE_COUNT
import java.time.LocalTime

/** Home when the borrower has at least one application: one card per application. */
@Composable
fun HomeScreenApplication(navController: NavHostController, viewModel: HomeViewModel = viewModel()) {
    val user by viewModel.user.collectAsState()
    val loans by viewModel.loans.collectAsState()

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

    // The application that is furthest along and still moving (the newest, if several are)
    val next = loans.applications.filter { it.nextStep != null }.maxByOrNull { it.status.ordinal }

    fun openApplication(id: String) {
        viewModel.select(id)
        navController.navigate("Status")
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            HomeHeader(user?.name) { navController.navigate("More") }
        }

        if (next != null) {
            item { NextStepCard(next.nextStep.orEmpty()) { openApplication(next.id) } }
        }

        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Your applications",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
                // Applications start with the property
                TextButton(onClick = { navController.navigate("PropertyPriceChecker") }) {
                    Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("New")
                }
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

        items(loans.applications, key = { it.id }) { app -> ApplicationCard(app) { openApplication(app.id) } }

        item { QuickActionsRow(navController, Modifier.padding(top = 8.dp)) }
    }
}

/** Greeting and the user's initials, which open More. */
@Composable
internal fun HomeHeader(name: String?, onOpenProfile: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(greeting(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                "Hello, ${name.orEmpty().substringBefore(' ')}",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold
            )
        }
        Avatar(name, Modifier.clip(CircleShape).clickable(onClickLabel = "Open your profile", onClick = onOpenProfile))
    }
}

private fun greeting(): String = when (LocalTime.now().hour) {
    in 5..11 -> "Good morning"
    in 12..17 -> "Good afternoon"
    else -> "Good evening"
}

/** Highlighted banner: what is happening now with the borrower's most advanced application. */
@Composable
private fun NextStepCard(text: String, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Card(
        colors = CardDefaults.cardColors(containerColor = colors.secondary, contentColor = colors.onSecondary),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Next step", style = MaterialTheme.typography.labelMedium, color = colors.onSecondary.copy(alpha = 0.8f))
            Text(text, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Button(
                onClick = onClick,
                colors = ButtonDefaults.buttonColors(
                    containerColor = colors.onSecondary,
                    contentColor = colors.secondary
                ),
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
            ) { Text("View progress") }
        }
    }
}

/** One application: approval chance, amount and how far along it is. Tapping opens it. */
@Composable
private fun ApplicationCard(app: LoanApplicationData, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Card(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                ChanceRing(app)
                Column(Modifier.weight(1f)) {
                    Text(
                        app.displayName,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    val chance = app.riskTier?.let { "${it.approvalLikelihood} approval chance" } ?: "Not assessed yet"
                    Text(
                        "${formatEuro(app.loanAmount)} · $chance",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.onSurfaceVariant
                    )
                }
                Icon(
                    Icons.AutoMirrored.Filled.KeyboardArrowRight,
                    contentDescription = "Open ${app.displayName}",
                    tint = colors.onSurfaceVariant
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                app.stagesDone?.let { done ->
                    LinearProgressIndicator(
                        progress = { done / STAGE_COUNT.toFloat() },
                        trackColor = colors.surfaceVariant,
                        drawStopIndicator = {},
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                Text(app.stepLabel, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
            }
        }
    }
}
