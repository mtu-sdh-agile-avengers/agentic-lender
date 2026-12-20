package com.example.alaimobileapp.AdditionalFunctions

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ApplicationSwitcher
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.ExpandableRow
import com.example.alaimobileapp.Common.IconTile
import com.example.alaimobileapp.Common.Pill
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Data.PaymentKind
import com.example.alaimobileapp.Data.PaymentRecord
import com.example.alaimobileapp.Data.PaymentStatus
import com.example.alaimobileapp.R
import com.stripe.android.PaymentConfiguration
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.PaymentSheetResult
import com.stripe.android.paymentsheet.rememberPaymentSheet
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Pays an application's fees through AL-Core and Stripe's PaymentSheet (sandbox: no real money).
 * The card is entered in Stripe's own sheet, so card details never pass through the app or AL-Core.
 * [initialKind] is the fee to select at first, e.g. the one whose Pay button was tapped.
 */
@Composable
fun PaymentScreen(
    navController: NavHostController,
    initialKind: PaymentKind? = null,
    viewModel: PaymentViewModel = viewModel()
) {
    val loans by viewModel.loansState.collectAsState()
    val history by viewModel.history.collectAsState()
    val historyError by viewModel.historyError.collectAsState()
    val state by viewModel.state.collectAsState()
    val app = loans.selected
    val context = LocalContext.current

    var picked by rememberSaveable { mutableStateOf(initialKind) }
    // The picked fee, or the first one that can be paid if none was picked or the picked one can't be
    val selected = picked?.takeIf { app?.canPay(it) == true }
        ?: PaymentKind.entries.firstOrNull { app?.canPay(it) == true }
        ?: PaymentKind.entries.first()

    val paymentSheet = rememberPaymentSheet { result: PaymentSheetResult ->
        when (result) {
            is PaymentSheetResult.Completed -> viewModel.sheetCompleted()
            is PaymentSheetResult.Canceled -> viewModel.sheetCanceled()
            is PaymentSheetResult.Failed -> viewModel.sheetFailed(result.error.localizedMessage)
        }
    }

    LaunchedEffect(Unit) { viewModel.refresh() }
    // AL-Core has created the payment: open Stripe's sheet with what it sent
    val checkout = state.checkout
    LaunchedEffect(checkout) {
        if (checkout != null) {
            PaymentConfiguration.init(context, checkout.publishableKey)
            paymentSheet.presentWithPaymentIntent(
                checkout.clientSecret,
                PaymentSheet.Configuration.Builder(checkout.merchantDisplayName)
                    // Hides "Pay with Link"; the other methods offered are set in the Stripe Dashboard
                    .link(PaymentSheet.LinkConfiguration(PaymentSheet.LinkConfiguration.Display.Never))
                    // Ireland is preselected; the borrower can still change it
                    .defaultBillingDetails(PaymentSheet.BillingDetails(address = PaymentSheet.Address(country = "IE")))
                    .build()
            )
            viewModel.sheetPresented()
        }
    }

    fun openReceipt(url: String) = context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))

    val outcome = state.outcome
    if (outcome != null) {
        BackHandler { viewModel.dismissResult() }
        PaymentResult(
            record = outcome,
            applicationName = loans.applications.firstOrNull { it.id == outcome.loanApplicationId }?.displayName,
            notice = state.notice,
            onReceipt = ::openReceipt,
            onSeeApplication = { navController.navigate("Status") },
            onDone = viewModel::dismissResult
        )
        return
    }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        ScreenHeader("Payments")
        if (app != null) {
            ApplicationSwitcher(
                applications = loans.applications,
                selectedId = app.id,
                caption = { if (it.isOpen) it.statusTitle else "Closed" },
                onSelect = viewModel::select
            ) {
                Text(
                    app.displayName,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(vertical = 8.dp)
                )
            }
        }

        when {
            app == null -> {
                Text("Submit a loan application first, then you can pay its verification fee. After that you can fast-track your appraisal.")
                Button(onClick = { navController.navigate("PropertyPriceChecker") }, modifier = Modifier.fillMaxWidth()) {
                    Text("Start application")
                }
            }
            state.confirming -> {
                Text("Confirming your payment with Stripe...", style = MaterialTheme.typography.bodyMedium)
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            !app.isOpen -> Text("This application is closed, so there is nothing to pay.")
            else -> {
                PaymentKind.entries.forEach { kind ->
                    FeeCard(
                        kind,
                        paid = app.hasPaid(kind),
                        locked = app.needsApplicationFeeFirst(kind),
                        selected = selected == kind
                    ) { picked = kind }
                }

                state.notice?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                ErrorText(state.error)

                if (app.hasPaid(selected)) {
                    Text("You've already paid both fees for this application.")
                } else {
                    Button(
                        onClick = { viewModel.pay(selected) },
                        enabled = !state.busy,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(painterResource(R.drawable.ic_lock), contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(if (state.busy) "Starting payment..." else "Pay ${formatEuro(selected.amountEur)}")
                    }
                    Text(
                        "Secure payment by Stripe · Test mode, no real money is taken",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Card(Modifier.fillMaxWidth()) {
                        ExpandableRow("Test card numbers") {
                            Text(
                                "• 4242 4242 4242 4242 succeeds\n" +
                                    "• 4000 0025 0000 3155 asks for verification\n" +
                                    "• 4000 0000 0000 0002 is declined\n" +
                                    "Use any future date and any CVC.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }

        if (history.isNotEmpty() || historyError != null) {
            Text(
                "History",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(top = 8.dp)
            )
            historyError?.let { error ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ErrorText(error, Modifier.weight(1f))
                    TextButton(onClick = viewModel::refresh) { Text("Retry") }
                }
            }
            history.forEach { record ->
                val applicationName = loans.applications.firstOrNull { it.id == record.loanApplicationId }?.displayName
                HistoryCard(record, applicationName, ::openReceipt)
            }
        }
    }
}

/** A fee to pick; not if it is already paid, or [locked] until the application fee is paid. */
@Composable
private fun FeeCard(kind: PaymentKind, paid: Boolean, locked: Boolean, selected: Boolean, onSelect: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val available = !paid && !locked
    val textColor = if (locked) colors.onSurfaceVariant else colors.onSurface
    Card(
        border = if (selected && available) BorderStroke(2.dp, colors.primary) else null,
        modifier = Modifier.fillMaxWidth()
    ) {
        Row(
            Modifier
                .selectable(selected = selected && available, enabled = available, role = Role.RadioButton, onClick = onSelect)
                .padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Column(Modifier.weight(1f)) {
                Text(kind.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold, color = textColor)
                Text(kind.description, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                if (locked) {
                    Row(
                        Modifier.padding(top = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(painterResource(R.drawable.ic_lock), contentDescription = null, tint = textColor, modifier = Modifier.size(14.dp))
                        Text("Pay the application fee first", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            if (paid) Pill("Paid ✓")
            else Text(
                formatEuro(kind.amountEur),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = textColor
            )
        }
    }
}

/** How a payment ended, in place of the form. */
@Composable
private fun PaymentResult(
    record: PaymentRecord,
    applicationName: String?,
    notice: String?,
    onReceipt: (String) -> Unit,
    onSeeApplication: () -> Unit,
    onDone: () -> Unit
) {
    val colors = MaterialTheme.colorScheme
    val failed = record.status == PaymentStatus.FAILED
    val (title, icon) = when (record.status) {
        PaymentStatus.SUCCEEDED -> "Payment complete" to rememberVectorPainter(Icons.Default.Check)
        PaymentStatus.FAILED -> "Payment failed" to rememberVectorPainter(Icons.Default.Close)
        PaymentStatus.REFUNDED -> "Payment refunded" to rememberVectorPainter(Icons.Default.Check)
        PaymentStatus.PENDING -> "Payment being confirmed" to painterResource(R.drawable.ic_schedule)
    }
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        IconTile(icon, size = 88.dp)
        Text(
            title,
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
            color = if (failed) colors.error else colors.onBackground
        )
        Text(formatEuro(record.amountEur), style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
        (record.failureReason ?: notice)?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant, textAlign = TextAlign.Center)
        }
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                listOfNotNull(
                    "For" to record.kind.title,
                    applicationName?.let { "Application" to it },
                    record.cardLast4?.let { last4 ->
                        "Card" to listOfNotNull(record.cardBrand?.replaceFirstChar { it.uppercase() }, "•••• $last4").joinToString(" ")
                    }
                ).forEach { (label, value) ->
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        Text(label, color = colors.onSurfaceVariant)
                        Text(value, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
                    }
                }
            }
        }
        record.receiptUrl?.let { url -> TextButton(onClick = { onReceipt(url) }) { Text("View receipt") } }
        if (record.status == PaymentStatus.SUCCEEDED) {
            Button(onClick = onSeeApplication, modifier = Modifier.fillMaxWidth()) { Text("See application") }
        }
        OutlinedButton(onClick = onDone, modifier = Modifier.fillMaxWidth()) { Text(if (failed) "Try again" else "Done") }
    }
}

@Composable
private fun HistoryCard(record: PaymentRecord, applicationName: String?, openReceipt: (String) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val date = SimpleDateFormat("d MMM yyyy", Locale.getDefault()).format(Date(record.paidAt ?: record.createdAt))
    Card(Modifier.fillMaxWidth()) {
        Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f)) {
                Text(record.kind.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                applicationName?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant) }
                Text(
                    listOfNotNull(date, record.cardLast4?.let { "card $it" }).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.onSurfaceVariant
                )
                record.receiptUrl?.let { url ->
                    TextButton(onClick = { openReceipt(url) }, contentPadding = PaddingValues(0.dp)) { Text("View receipt") }
                }
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(formatEuro(record.amountEur), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                Text(
                    record.status.label,
                    style = MaterialTheme.typography.bodySmall,
                    color = when (record.status) {
                        PaymentStatus.SUCCEEDED -> colors.primary
                        PaymentStatus.FAILED -> colors.error
                        else -> colors.onSurfaceVariant
                    }
                )
            }
        }
    }
}
