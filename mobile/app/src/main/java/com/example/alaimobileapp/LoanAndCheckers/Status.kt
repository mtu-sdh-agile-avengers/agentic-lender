package com.example.alaimobileapp.LoanAndCheckers

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ActionRow
import com.example.alaimobileapp.Common.ApplicationSwitcher
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.Pill
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Common.Stage
import com.example.alaimobileapp.Common.StageState
import com.example.alaimobileapp.Common.StageTracker
import com.example.alaimobileapp.Common.formatDate
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Common.formatEuroShort
import com.example.alaimobileapp.Common.formatPercent
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.LoanCalculator
import com.example.alaimobileapp.Data.LoanStatus
import com.example.alaimobileapp.Data.PaymentKind
import com.example.alaimobileapp.R
import java.util.Locale

/**
 * Application page: one of the borrower's applications (the first one unless another was picked;
 * tap its name to switch), split into progress, details and fees. Data comes from AL-Core and is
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
        if (app == null) ScreenHeader("Loan applications", modifier = Modifier.padding(horizontal = 16.dp))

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

        var tab by rememberSaveable { mutableStateOf(StatusTab.PROGRESS) }
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            ApplicationHeader(
                app = app,
                applications = loans.applications,
                withdrawing = action.busy,
                onSelect = viewModel::select,
                onNew = { navController.navigate("PropertyPriceChecker") },
                onWithdraw = { viewModel.withdraw(app.id) }
            )
            ErrorText(action.error)
            KeyFigures(app)
            TabPicker(tab) { tab = it }
            when (tab) {
                StatusTab.PROGRESS -> ProgressTab(app, navController)
                StatusTab.DETAILS -> DetailsTab(app)
                StatusTab.FEES -> FeesTab(app, navController)
            }
        }
    }
}

private enum class StatusTab(val label: String) { PROGRESS("Progress"), DETAILS("Details"), FEES("Fees") }

/** The application's name (tap to switch to another one) and a menu: new application, withdraw. */
@Composable
private fun ApplicationHeader(
    app: LoanApplicationData,
    applications: List<LoanApplicationData>,
    withdrawing: Boolean,
    onSelect: (String) -> Unit,
    onNew: () -> Unit,
    onWithdraw: () -> Unit
) {
    var menuOpen by remember { mutableStateOf(false) }
    var confirming by remember { mutableStateOf(false) }

    Row(verticalAlignment = Alignment.CenterVertically) {
        ApplicationSwitcher(
            applications = applications,
            selectedId = app.id,
            caption = { "${formatEuro(it.loanAmount)} · ${it.statusTitle}" },
            onSelect = onSelect,
            modifier = Modifier.weight(1f)
        ) {
            Column {
                Text(
                    app.displayName,
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    if (withdrawing) "Withdrawing..." else app.statusTitle,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        Box {
            IconButton(onClick = { menuOpen = true }) {
                Icon(Icons.Default.MoreVert, contentDescription = "More options")
            }
            DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                DropdownMenuItem(text = { Text("New application") }, onClick = { menuOpen = false; onNew() })
                if (app.isOpen) {
                    DropdownMenuItem(
                        text = { Text("Withdraw application", color = MaterialTheme.colorScheme.error) },
                        enabled = !withdrawing,
                        onClick = { menuOpen = false; confirming = true }
                    )
                }
            }
        }
    }

    if (confirming) {
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text("Withdraw this application?") },
            text = { Text("\"${app.displayName}\" will be closed and can't be reopened. You can submit a new application later.") },
            confirmButton = {
                TextButton(onClick = { confirming = false; onWithdraw() }) {
                    Text("Withdraw", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = { TextButton(onClick = { confirming = false }) { Text("Keep it") } }
        )
    }
}

/** Highlighted card: approval likelihood and the four figures that matter most. */
@Composable
private fun KeyFigures(app: LoanApplicationData) {
    val colors = MaterialTheme.colorScheme
    Card(
        colors = CardDefaults.cardColors(containerColor = colors.secondary, contentColor = colors.onSecondary),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "AI approval likelihood",
                        style = MaterialTheme.typography.labelMedium,
                        color = colors.onSecondary.copy(alpha = 0.8f)
                    )
                    Text(
                        app.approvalLikelihood ?: if (app.isOpen) "Pending AI assessment" else "Not assessed",
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold
                    )
                }
                app.riskTier?.let { Pill("${it.apiValue} risk", container = colors.onSecondary, content = colors.secondary) }
            }
            app.approvalChancePercent?.let { chance ->
                LinearProgressIndicator(
                    progress = { (chance / 100.0).toFloat() },
                    color = colors.tertiary,
                    trackColor = colors.onSecondary.copy(alpha = 0.2f),
                    drawStopIndicator = {},
                    modifier = Modifier.fillMaxWidth()
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Figure("Loan", formatEuroShort(app.loanAmount), Modifier.weight(1f))
                Figure("Property", formatEuroShort(app.propertyValue), Modifier.weight(1f))
                Figure("LTV", formatPercent(app.ltv), Modifier.weight(1f))
                Figure("DTI (est.)", formatPercent(app.dti), Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun TabPicker(selected: StatusTab, onSelect: (StatusTab) -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier
            .fillMaxWidth()
            .background(colors.outlineVariant, CircleShape)
            .padding(4.dp)
            .selectableGroup()
    ) {
        StatusTab.entries.forEach { tab ->
            val isSelected = tab == selected
            Box(
                Modifier
                    .weight(1f)
                    .clip(CircleShape)
                    .background(if (isSelected) colors.surfaceContainerLow else Color.Transparent)
                    .selectable(selected = isSelected, role = Role.Tab, onClick = { onSelect(tab) })
                    .padding(vertical = 12.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(
                    tab.label,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = if (isSelected) FontWeight.Bold else FontWeight.Medium,
                    color = if (isSelected) colors.onSecondaryContainer else colors.onSurface
                )
            }
        }
    }
}

/** Where the application is, the underwriter's decision, and what the borrower can do now. */
@Composable
private fun ProgressTab(app: LoanApplicationData, navController: NavHostController) {
    val colors = MaterialTheme.colorScheme

    app.decision?.let { decision ->
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    if (decision.approved) "Approved by the underwriter" else "Declined by the underwriter",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = if (decision.approved) colors.onSecondaryContainer else colors.error
                )
                Text(decision.reason, style = MaterialTheme.typography.bodyMedium)
                decision.conditions.forEach { Text("• $it", style = MaterialTheme.typography.bodyMedium) }
            }
        }
    }

    Card(Modifier.fillMaxWidth()) { StageTracker(loanStages(app), Modifier.padding(20.dp)) }

    if (app.isOpen && app.tips.isNotEmpty()) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("How to improve your chances", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                app.tips.forEach { tip -> Text("• $tip", style = MaterialTheme.typography.bodyMedium) }
            }
        }
    }

    // The application fee comes first; fast-track is offered only once it is paid
    if (app.canPay(PaymentKind.VERIFICATION_FEE)) {
        Card(Modifier.fillMaxWidth()) {
            ActionRow(
                painterResource(R.drawable.ic_credit_card),
                "Pay your application fee",
                PaymentKind.VERIFICATION_FEE.description,
                trailing = formatEuro(PaymentKind.VERIFICATION_FEE.amountEur)
            ) { navController.navigate(paymentRoute(PaymentKind.VERIFICATION_FEE)) }
        }
    } else if (app.canPay(PaymentKind.FAST_TRACK)) {
        Card(Modifier.fillMaxWidth()) {
            ActionRow(
                painterResource(R.drawable.ic_bolt),
                "Fast-track your appraisal",
                "Reach review sooner",
                trailing = formatEuro(PaymentKind.FAST_TRACK.amountEur)
            ) { navController.navigate(paymentRoute(PaymentKind.FAST_TRACK)) }
        }
    }

    Button(onClick = { navController.navigate("BrokerContact") }, modifier = Modifier.fillMaxWidth()) {
        Icon(painterResource(R.drawable.ic_chat), contentDescription = null, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text("Message your broker")
    }
}

/** Every figure of the application, in full. */
@Composable
private fun DetailsTab(app: LoanApplicationData) {
    val property = app.property
    DetailsCard(
        "Loan",
        "Loan amount" to formatEuro(app.loanAmount),
        "Deposit" to formatEuro(app.deposit),
        "Term" to "${app.termYears} years",
        "Monthly repayment (est. at ${LoanCalculator.ratePercentLabel})" to formatEuro(app.monthlyPayment),
        "Loan-to-value (LTV)" to formatPercent(app.ltv),
        "Debt-to-income (DTI, est.)" to formatPercent(app.dti),
        "Digital loan note" to app.loanNoteState
    )
    DetailsCard(
        "Property",
        "Value" to formatEuro(app.propertyValue),
        "Address" to property.address?.takeIf { it.isNotBlank() },
        "County" to property.county,
        "Type" to property.type.label,
        "Bedrooms" to property.bedrooms.toString(),
        "Bathrooms" to property.bathrooms.toString(),
        "Floor area" to String.format(Locale.UK, "%.0f m²", property.sqm),
        "BER" to (property.ber?.name ?: "Not given")
    )
    DetailsCard(
        "You",
        "Yearly income" to formatEuro(app.annualIncome),
        "Yearly debt repayments" to formatEuro(app.annualDebt),
        "First-time buyer" to if (app.firstTimeBuyer) "Yes" else "No"
    )
}

/** A titled list of label and value; rows without a value are left out. */
@Composable
private fun DetailsCard(title: String, vararg rows: Pair<String, String?>) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            rows.forEach { (label, value) ->
                if (value != null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Text(
                            label,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f)
                        )
                        Text(
                            value,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.End,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun FeesTab(app: LoanApplicationData, navController: NavHostController) {
    PaymentKind.entries.forEach { kind ->
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Column(Modifier.weight(1f)) {
                        Text(kind.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                        Text(
                            kind.description,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    if (app.hasPaid(kind)) Pill("Paid ✓")
                }
                if (app.isOpen && app.needsApplicationFeeFirst(kind)) {
                    Text(
                        "Pay the application fee first to unlock this.",
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold
                    )
                }
                if (app.canPay(kind)) {
                    Button(onClick = { navController.navigate(paymentRoute(kind)) }, modifier = Modifier.fillMaxWidth()) {
                        Text("Pay ${formatEuro(kind.amountEur)}")
                    }
                }
            }
        }
    }
    if (!app.isOpen) {
        Text(
            "Fees can only be paid while an application is open.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    TextButton(onClick = { navController.navigate("MakePayment") }) { Text("Payment history and receipts") }
}

/** Opens the payment screen with [kind] selected. */
private fun paymentRoute(kind: PaymentKind) = "MakePayment?kind=${kind.apiValue}"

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
                index == current + 1 -> Stage(label, "Now", StageState.ACTIVE, detail = stageDetail(status, app))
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

/** What is happening during the stage the application is in. */
private fun stageDetail(stage: LoanStatus, app: LoanApplicationData): String? = when (stage) {
    LoanStatus.AI_DELIBERATED ->
        if (app.brokerId == null) "Starts once a broker picks up your application" else "Your broker starts the AI assessment"
    LoanStatus.UNDERWRITER_APPROVED -> "A bank officer checks your file"
    LoanStatus.FUNDED -> "Your loan is being paid out"
    else -> null
}

/** One figure inside the highlighted card. */
@Composable
internal fun Figure(label: String, value: String, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSecondary.copy(alpha = 0.8f),
            maxLines = 1
        )
        Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}
