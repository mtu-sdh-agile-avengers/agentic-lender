package com.example.alaimobileapp.LoanAndCheckers

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedCard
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
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ApplicationChip
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Common.StageTracker
import com.example.alaimobileapp.Common.StatCard
import com.example.alaimobileapp.Common.formatDate
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Common.formatPercent
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.LoanCalculator
import com.example.alaimobileapp.Data.PaymentKind

/**
 * Application page: a row of the borrower's applications to pick from, and every detail of
 * the picked one (the first one unless another was picked).
 */
@Composable
fun StatusScreen(navController: NavHostController, viewModel: LoanViewModel = viewModel()) {
    val loans by viewModel.loans.collectAsState()
    val app = loans.selected

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        val count = loans.applications.size
        ScreenHeader(
            "Loan applications",
            if (count == 0) null
            else "$count active ${if (count == 1) "application" else "applications"} · Select one to view its progress.",
            Modifier.padding(horizontal = 16.dp)
        )

        if (app == null) {
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("You haven't submitted an application yet.")
                Button(onClick = { navController.navigate("LoanApplication") }, modifier = Modifier.fillMaxWidth()) {
                    Text("Start application")
                }
            }
            return@Column
        }

        ApplicationPicker(
            applications = loans.applications,
            selectedId = app.id,
            onSelect = viewModel::select,
            onNew = { navController.navigate("LoanApplication") }
        )

        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            ApplicationDetails(app, navController, onAdvance = { viewModel.advanceDemo(app.id) })
        }
    }
}

/** Horizontal, scrollable list of applications by name, plus a "New application" tile at the end. */
@Composable
private fun ApplicationPicker(
    applications: List<LoanApplicationData>,
    selectedId: Long,
    onSelect: (Long) -> Unit,
    onNew: () -> Unit
) {
    val listState = rememberLazyListState()
    // Keep the selected application in view, e.g. after opening it from Home
    LaunchedEffect(selectedId) {
        val index = applications.indexOfFirst { it.id == selectedId }
        if (index >= 0) listState.animateScrollToItem(index)
    }

    LazyRow(
        state = listState,
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        items(applications, key = { it.id }) { application ->
            ApplicationChip(
                name = application.name,
                caption = "${formatEuro(application.assessment.loanAmount)} · ${application.statusTitle}",
                selected = application.id == selectedId,
                onClick = { onSelect(application.id) }
            )
        }
        item {
            OutlinedCard(
                onClick = onNew,
                shape = MaterialTheme.shapes.small,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.tertiary),
                colors = CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest)
            ) {
                Box(Modifier.padding(horizontal = 20.dp, vertical = 21.dp), contentAlignment = Alignment.Center) {
                    Text(
                        "+ New application",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
            }
        }
    }
}

@Composable
private fun ApplicationDetails(app: LoanApplicationData, navController: NavHostController, onAdvance: () -> Unit) {
    val a = app.assessment
    val colors = MaterialTheme.colorScheme

    // Highlighted card (dark emerald in the wireframe): approval likelihood and key figures
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = colors.secondary, contentColor = colors.onSecondary),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(app.name, style = MaterialTheme.typography.labelLarge, color = colors.tertiary)
            Text("AL-AI approval likelihood", style = MaterialTheme.typography.labelMedium, color = colors.onSecondary.copy(alpha = 0.7f))
            Text(
                "${a.approvalLabel} (${a.approvalScore}%)",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )
            LinearProgressIndicator(
                progress = { a.approvalScore / 100f },
                color = colors.tertiary,
                trackColor = Color.White.copy(alpha = 0.15f),
                modifier = Modifier.fillMaxWidth()
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Figure("LTV", formatPercent(a.ltv), Modifier.weight(1f))
                Figure("DTI", formatPercent(a.dti), Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Figure("Loan value", formatEuro(a.loanAmount), Modifier.weight(1f))
                Figure("Property value", formatEuro(app.propertyValue), Modifier.weight(1f))
            }
        }
    }

    if (a.tips.isNotEmpty()) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("How to improve your chances", style = MaterialTheme.typography.labelLarge)
                a.tips.forEach { tip -> Text("• $tip", style = MaterialTheme.typography.bodyMedium) }
            }
        }
    }

    // Stage of application tracker
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Application status",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f)
                )
                Text(
                    app.statusTitle,
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.onSecondaryContainer,
                    modifier = Modifier
                        .background(colors.secondaryContainer, MaterialTheme.shapes.small)
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }
            StageTracker(
                stepsDone = app.stepsDone,
                submittedOn = formatDate(app.submittedAt),
                finalLabel = if (app.approved) "Approved" else "Declined"
            )
            Text("Digital loan note: ${app.loanNoteState}", style = MaterialTheme.typography.bodyMedium)
        }
    }

    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        StatCard(
            "Monthly",
            formatEuro(a.monthlyPayment),
            Modifier.weight(1f),
            caption = "${app.termYears} yrs at ${(LoanCalculator.ANNUAL_RATE * 100).toInt()}%"
        )
        StatCard("Term", "${app.termYears} years", Modifier.weight(1f))
    }

    Text("Speed things up", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
    PaymentKind.values().forEach { kind ->
        val paid = app.hasPaid(kind)
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(kind.title, fontWeight = FontWeight.Bold)
                Text(kind.description, style = MaterialTheme.typography.bodySmall)
                if (paid) {
                    Text("Paid ✓", color = colors.primary)
                } else {
                    OutlinedButton(onClick = { navController.navigate("MakePayment") }) {
                        Text("Pay ${formatEuro(kind.amountEur)}")
                    }
                }
            }
        }
    }

    Button(onClick = { navController.navigate("BrokerContact") }, modifier = Modifier.fillMaxWidth()) {
        Text("Message my broker")
    }

    if (!app.isFinished) {
        TextButton(onClick = onAdvance, modifier = Modifier.fillMaxWidth()) {
            Text("Demo: simulate next stage")
        }
    }
}

/** One figure inside the highlighted card. */
@Composable
private fun Figure(label: String, value: String, modifier: Modifier = Modifier) {
    Column(
        modifier
            .background(Color.White.copy(alpha = 0.08f), MaterialTheme.shapes.small)
            .padding(12.dp)
    ) {
        Text(
            label.uppercase(),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSecondary.copy(alpha = 0.7f)
        )
        Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
    }
}
