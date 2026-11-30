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
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ApplicationChip
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Common.Stage
import com.example.alaimobileapp.Common.StageState
import com.example.alaimobileapp.Common.StageTracker
import com.example.alaimobileapp.Common.StatCard
import com.example.alaimobileapp.Common.formatDate
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Common.formatPercent
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.LoanCalculator
import com.example.alaimobileapp.Data.LoanStatus
import com.example.alaimobileapp.Data.PaymentKind

/**
 * Application page: a row of the borrower's applications to pick from, and every detail of
 * the picked one (the first one unless another was picked). Data comes from AL-Core and is
 * refreshed each time the page opens.
 */
@Composable
fun StatusScreen(navController: NavHostController, viewModel: LoanViewModel = viewModel()) {
    val loans by viewModel.loans.collectAsState()
    val action by viewModel.action.collectAsState()
    val app = loans.selected

    LaunchedEffect(Unit) { viewModel.refresh() }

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
            else "$count ${if (count == 1) "application" else "applications"} · Select one to view its progress.",
            Modifier.padding(horizontal = 16.dp)
        )

        if (loans.loading && !loans.loaded) {
            LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 16.dp))
        }
        loans.error?.let { error ->
            Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                ErrorText(error, Modifier.weight(1f))
                TextButton(onClick = viewModel::refresh) { Text("Retry") }
            }
        }

        if (app == null) {
            if (loans.loaded) {
                Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("You haven't submitted an application yet.")
                    Button(onClick = { navController.navigate("PropertyPriceChecker") }, modifier = Modifier.fillMaxWidth()) {
                        Text("Start with a property")
                    }
                }
            }
            return@Column
        }

        ApplicationPicker(
            applications = loans.applications,
            selectedId = app.id,
            onSelect = viewModel::select,
            onNew = { navController.navigate("PropertyPriceChecker") }
        )

        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            ApplicationDetails(
                app = app,
                navController = navController,
                withdrawing = action.busy,
                withdrawError = action.error,
                onWithdraw = { viewModel.withdraw(app.id) }
            )
        }
    }
}

/** Horizontal, scrollable list of applications by name, plus a "New application" tile at the end. */
@Composable
private fun ApplicationPicker(
    applications: List<LoanApplicationData>,
    selectedId: String,
    onSelect: (String) -> Unit,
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
                name = application.displayName,
                caption = "${formatEuro(application.loanAmount)} · ${application.statusTitle}",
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
private fun ApplicationDetails(
    app: LoanApplicationData,
    navController: NavHostController,
    withdrawing: Boolean,
    withdrawError: String?,
    onWithdraw: () -> Unit
) {
    val colors = MaterialTheme.colorScheme

    // Highlighted card (dark emerald in the wireframe): approval likelihood and key figures
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = colors.secondary, contentColor = colors.onSecondary),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(app.displayName, style = MaterialTheme.typography.labelLarge, color = colors.tertiary)
            Text(
                "AL-AI approval likelihood",
                style = MaterialTheme.typography.labelMedium,
                color = colors.onSecondary.copy(alpha = 0.7f)
            )
            Text(
                app.approvalLikelihood ?: if (app.isOpen) "Pending AI assessment" else "Not assessed",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )
            app.riskTier?.let { tier ->
                Text(
                    "Risk tier: ${tier.apiValue}",
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.onSecondary.copy(alpha = 0.7f)
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Figure("LTV", formatPercent(app.ltv), Modifier.weight(1f))
                Figure("DTI (est.)", formatPercent(app.dti), Modifier.weight(1f))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Figure("Loan value", formatEuro(app.loanAmount), Modifier.weight(1f))
                Figure("Property value", formatEuro(app.propertyValue), Modifier.weight(1f))
            }
        }
    }

    // Underwriter's decision, once there is one
    app.decision?.let { decision ->
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    if (decision.approved) "Approved by the underwriter" else "Declined by the underwriter",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = if (decision.approved) colors.primary else colors.error
                )
                Text(decision.reason, style = MaterialTheme.typography.bodyMedium)
                decision.conditions.forEach { Text("• $it", style = MaterialTheme.typography.bodyMedium) }
            }
        }
    }

    if (app.isOpen && app.tips.isNotEmpty()) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("How to improve your chances", style = MaterialTheme.typography.labelLarge)
                app.tips.forEach { tip -> Text("• $tip", style = MaterialTheme.typography.bodyMedium) }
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
            StageTracker(loanStages(app))
            Text("Digital loan note: ${app.loanNoteState}", style = MaterialTheme.typography.bodyMedium)
        }
    }

    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        StatCard(
            "Monthly (est.)",
            formatEuro(app.monthlyPayment),
            Modifier.weight(1f),
            caption = "${app.termYears} yrs at ${LoanCalculator.ratePercentLabel}"
        )
        StatCard(
            "Deposit",
            formatEuro(app.deposit),
            Modifier.weight(1f),
            caption = if (app.firstTimeBuyer) "First-time buyer" else null
        )
    }

    if (app.isOpen) {
        Text("Speed things up", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        PaymentKind.entries.forEach { kind ->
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
    }

    Button(onClick = { navController.navigate("BrokerContact") }, modifier = Modifier.fillMaxWidth()) {
        Text("Message my broker")
    }

    if (app.isOpen) {
        WithdrawButton(app.displayName, withdrawing, withdrawError, onWithdraw)
    }
}

/** "Withdraw application", with an "Are you sure?" dialog. Only for open applications. */
@Composable
private fun WithdrawButton(name: String, busy: Boolean, error: String?, onConfirm: () -> Unit) {
    var confirming by remember { mutableStateOf(false) }

    ErrorText(error)
    OutlinedButton(
        onClick = { confirming = true },
        enabled = !busy,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.error),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
        modifier = Modifier.fillMaxWidth()
    ) { Text(if (busy) "Withdrawing..." else "Withdraw application") }

    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text("Withdraw this application?") },
            text = { Text("\"$name\" will be closed and can't be reopened. You can submit a new application later.") },
            confirmButton = {
                TextButton(onClick = { confirming = false; onConfirm() }) {
                    Text("Withdraw", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text("Keep it") } }
        )
    }
}

/** The API's stages, in order, with the label shown for each. Closed is handled separately. */
private val STAGES = listOf(
    LoanStatus.APPLIED to "Application submitted",
    LoanStatus.AI_DELIBERATED to "AI assessment",
    LoanStatus.UNDERWRITER_APPROVED to "Underwriter approval",
    LoanStatus.FUNDED to "Funded"
)

/** Tracker rows for an application, from its status and status history. */
private fun loanStages(app: LoanApplicationData): List<Stage> {
    fun dateOf(status: LoanStatus) = app.changedAt(status)?.let(::formatDate)

    if (app.status != LoanStatus.CLOSED) {
        val current = STAGES.indexOfFirst { it.first == app.status }
        return STAGES.mapIndexed { index, (status, label) ->
            when {
                index <= current -> Stage(label, dateOf(status) ?: "Done", StageState.DONE)
                index == current + 1 -> Stage(label, "In progress", StageState.ACTIVE)
                else -> Stage(label, "Pending", StageState.PENDING)
            }
        }
    }

    // Closed: stages it reached, stages it never got to, then why it closed
    val rows = STAGES.map { (status, label) ->
        val date = dateOf(status)
        if (date != null) Stage(label, date, StageState.DONE) else Stage(label, "", StageState.SKIPPED)
    }
    val reason = app.closedReason ?: "Closed"
    val closedOn = dateOf(LoanStatus.CLOSED).orEmpty()
    val last = if (reason == "Completed") Stage("Completed", closedOn, StageState.DONE)
    else Stage(reason, closedOn, StageState.STOPPED)
    return rows + last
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
