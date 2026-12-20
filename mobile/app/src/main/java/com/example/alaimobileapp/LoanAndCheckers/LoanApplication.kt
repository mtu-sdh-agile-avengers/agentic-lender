package com.example.alaimobileapp.LoanAndCheckers

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.HighlightCard
import com.example.alaimobileapp.Common.IconTile
import com.example.alaimobileapp.Common.NumberField
import com.example.alaimobileapp.Common.StepHeader
import com.example.alaimobileapp.Common.TermSlider
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Common.formatEuroShort
import com.example.alaimobileapp.Common.formatPercent
import com.example.alaimobileapp.Data.LoanCalculator
import com.example.alaimobileapp.Data.NewLoanApplication
import com.example.alaimobileapp.Data.PropertySpec

/**
 * Step 2 of a loan application: the borrower's finances. Step 1 is the property, picked in the
 * Fair-Price Checker; without one this screen sends the borrower there first.
 */
@Composable
fun LoanApplicationScreen(navController: NavHostController, viewModel: LoanViewModel = viewModel()) {
    val property by viewModel.draftProperty.collectAsState()
    val action by viewModel.action.collectAsState()

    val chosen = property
    if (chosen == null) {
        ChoosePropertyFirst(navController)
        return
    }

    // TODO(api): re-enable the loan name once AL-Core stores it (see AlCoreApi.submitLoanApplication)
    // var name by rememberSaveable { mutableStateOf("") }
    var income by rememberSaveable { mutableStateOf("") }
    var debt by rememberSaveable { mutableStateOf("") }
    var deposit by rememberSaveable { mutableStateOf("") }
    var term by rememberSaveable { mutableFloatStateOf(30f) }
    var firstTimeBuyer by rememberSaveable { mutableStateOf(false) }
    var submitAttempted by rememberSaveable { mutableStateOf(false) }

    val price = chosen.askingPrice ?: 0.0
    val incomeV = income.toDoubleOrNull()
    val debtV = debt.toDoubleOrNull() ?: 0.0
    val depositV = deposit.toDoubleOrNull()

    val incomeError = if (submitAttempted && (incomeV == null || incomeV <= 0)) "Enter your annual income" else null
    val depositError = when {
        submitAttempted && (depositV == null || depositV <= 0) -> "Enter your deposit"
        depositV != null && depositV >= price -> "Deposit must be less than the asking price"
        else -> null
    }

    val valid = incomeV != null && incomeV > 0 && depositV != null && depositV > 0 && depositV < price

    val preview = if (valid) LoanCalculator.assess(incomeV, debtV, depositV, term.toInt(), price) else null

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        StepHeader(2, 2, "Your finances")

        ChosenPropertyCard(chosen) { navController.navigate("PropertyPriceChecker") }

        // TODO(api): re-enable the loan name once AL-Core stores it
        // OutlinedTextField(
        //     value = name,
        //     onValueChange = { name = it.take(40) },
        //     label = { Text("Loan name (optional)") },
        //     placeholder = { Text(chosen.label) },
        //     supportingText = { Text("e.g. First home, Holiday home") },
        //     singleLine = true,
        //     modifier = Modifier.fillMaxWidth()
        // )

        NumberField("Household income (per year)", income, { income = it }, prefix = "€", error = incomeError)
        NumberField("Debt repayments (per year)", debt, { debt = it }, prefix = "€")
        NumberField("Deposit", deposit, { deposit = it }, prefix = "€", error = depositError)

        TermSlider(term) { term = it }

        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("First-time buyer", style = MaterialTheme.typography.bodyLarge)
                Text(
                    "You have never owned a home before",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Switch(checked = firstTimeBuyer, onCheckedChange = { firstTimeBuyer = it })
        }

        if (preview != null) {
            HighlightCard {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Figure("Loan", formatEuroShort(preview.loanAmount), Modifier.weight(1f))
                    Figure("Monthly", formatEuro(preview.monthlyPayment), Modifier.weight(1f))
                    Figure("LTV", formatPercent(preview.ltv), Modifier.weight(1f))
                    Figure("DTI (est.)", formatPercent(preview.dti), Modifier.weight(1f))
                }
            }
            Text(
                "Your approval likelihood comes from the AI assessment after you submit.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        ErrorText(action.error)

        Button(
            onClick = {
                submitAttempted = true
                viewModel.clearActionError()
                if (valid) {
                    viewModel.submit(
                        NewLoanApplication(
                            name = "", // TODO(api): name, once AL-Core stores it
                            annualIncome = incomeV,
                            annualDebt = debtV,
                            deposit = depositV,
                            termYears = term.toInt(),
                            firstTimeBuyer = firstTimeBuyer,
                            property = chosen
                        )
                    ) {
                        // Home (now listing applications) underneath, the new application on top
                        navController.navigate("HomeScreenWithApplication") {
                            popUpTo(navController.graph.id) { inclusive = true }
                        }
                        navController.navigate("Status")
                    }
                }
            },
            enabled = !action.busy,
            modifier = Modifier.fillMaxWidth()
        ) { Text(if (action.busy) "Submitting..." else "Submit application") }
    }
}

/** No property picked yet: applications start in the Fair-Price Checker. */
@Composable
private fun ChoosePropertyFirst(navController: NavHostController) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        StepHeader(1, 2, "Start with the property")
        Card(Modifier.fillMaxWidth()) {
            Column(
                Modifier.padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                IconTile(rememberVectorPainter(Icons.Default.Home), size = 64.dp)
                Text(
                    "Check the property you want to buy. When you have its valuation, tap " +
                        "\"Use for my application\" to add your finances.",
                    style = MaterialTheme.typography.bodyMedium,
                    textAlign = TextAlign.Center
                )
                Button(onClick = { navController.navigate("PropertyPriceChecker") }, modifier = Modifier.fillMaxWidth()) {
                    Text("Check a property")
                }
            }
        }
    }
}

@Composable
private fun ChosenPropertyCard(property: PropertySpec, onChange: () -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Row(
            Modifier.padding(start = 16.dp, end = 4.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            IconTile(rememberVectorPainter(Icons.Default.Home), size = 40.dp)
            Column(Modifier.weight(1f)) {
                Text(property.label, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                Text(
                    "${formatEuro(property.askingPrice ?: 0.0)} · ${property.bedrooms} bed · ${property.sqm.toInt()} m²",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            TextButton(onClick = onChange) { Text("Change") }
        }
    }
}
