package com.example.alaimobileapp.LoanAndCheckers

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.HighlightCaption
import com.example.alaimobileapp.Common.HighlightCard
import com.example.alaimobileapp.Common.NumberField
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Common.TermSlider
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Data.LoanCalculator

/** Borrowing estimator: the result stays at the top and follows the figures below it. */
@Composable
fun BorrowAmountEstimatorScreen(navController: NavHostController) {
    var income by rememberSaveable { mutableStateOf("") }
    var debt by rememberSaveable { mutableStateOf("") }
    var deposit by rememberSaveable { mutableStateOf("") }
    var term by rememberSaveable { mutableFloatStateOf(30f) }

    val incomeV = income.toDoubleOrNull() ?: 0.0
    val debtV = debt.toDoubleOrNull() ?: 0.0
    val depositV = deposit.toDoubleOrNull() ?: 0.0
    // Without a deposit the 90% loan-to-value limit makes the answer €0, so wait until it is entered
    val result = if (incomeV > 0 && deposit.isNotBlank()) LoanCalculator.maxBorrow(incomeV, debtV, depositV, term.toInt()) else null

    // On a short screen (e.g. held sideways) there is no room to pin the result: scroll everything
    val scroll = rememberScrollState()
    val pinResult = LocalConfiguration.current.screenHeightDp >= 600
    Column(
        Modifier
            .fillMaxSize()
            .then(if (pinResult) Modifier else Modifier.verticalScroll(scroll))
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        ScreenHeader("How much can I borrow?")
        HighlightCard {
            HighlightCaption("You could borrow up to")
            Text(
                if (result != null) formatEuro(result.maxLoan) else "€ –",
                style = MaterialTheme.typography.displaySmall,
                fontWeight = FontWeight.Bold
            )
            if (result != null) {
                HighlightCaption("Property price up to ${formatEuro(result.maxPropertyPrice)}")
                HighlightCaption("Limited by ${result.limitingFactor}")
            } else {
                HighlightCaption("Enter your ${if (incomeV > 0) "deposit" else "income"} to see an estimate")
            }
        }

        Column(
            if (pinResult) Modifier.weight(1f).verticalScroll(scroll) else Modifier,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            NumberField("Household income (per year)", income, { income = it }, prefix = "€")
            NumberField("Debt repayments (per year)", debt, { debt = it }, prefix = "€")
            NumberField("Deposit", deposit, { deposit = it }, prefix = "€")
            TermSlider(term) { term = it }
            Text(
                "Assumes ${LoanCalculator.ratePercentLabel} interest. A guide, not a loan offer.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Button(
                onClick = { navController.navigate("PropertyPriceChecker") },
                modifier = Modifier.fillMaxWidth()
            ) { Text("Start an application") }
        }
    }
}
