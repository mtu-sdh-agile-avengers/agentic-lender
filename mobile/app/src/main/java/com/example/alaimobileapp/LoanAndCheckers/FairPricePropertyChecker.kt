package com.example.alaimobileapp.LoanAndCheckers

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.DropdownField
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.NumberField
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Data.BerRating
import com.example.alaimobileapp.Data.Counties
import com.example.alaimobileapp.Data.PriceVerdict
import com.example.alaimobileapp.Data.PropertySpec
import com.example.alaimobileapp.Data.PropertyType
import kotlin.math.abs

private const val BER_UNKNOWN = "Don't know / exempt"

/**
 * Fair-Price Checker, and step 1 of a loan application: the property checked here is the one
 * applied for ("Use this property for my application").
 */
@Composable
fun PropertyPriceCheckerScreen(navController: NavHostController, viewModel: PropertyViewModel = viewModel()) {
    // Start from the property already picked for an application (e.g. after "Change property")
    val draft = viewModel.draftProperty.value
    var county by rememberSaveable { mutableStateOf(draft?.county) }
    var address by rememberSaveable { mutableStateOf(draft?.address.orEmpty()) }
    var sqm by rememberSaveable { mutableStateOf(draft?.sqm?.toLong()?.toString().orEmpty()) }
    var bedrooms by rememberSaveable { mutableStateOf(draft?.bedrooms) }
    var bathrooms by rememberSaveable { mutableStateOf(draft?.bathrooms) }
    var type by rememberSaveable { mutableStateOf(draft?.type) }
    // A BER grade label, or BER_UNKNOWN
    var ber by rememberSaveable { mutableStateOf(draft?.let { it.ber?.label ?: BER_UNKNOWN }) }
    var asking by rememberSaveable { mutableStateOf(draft?.askingPrice?.toLong()?.toString().orEmpty()) }
    var attempted by rememberSaveable { mutableStateOf(false) }
    var applyAttempted by rememberSaveable { mutableStateOf(false) }

    val state by viewModel.state.collectAsState()
    val scrollState = rememberScrollState()

    // The valuation appears below the button, usually off-screen: bring it into view
    LaunchedEffect(state.result, state.error) {
        if (state.result != null || state.error != null) scrollState.animateScrollTo(scrollState.maxValue)
    }

    val sqmV = sqm.toDoubleOrNull()
    val sqmValid = sqmV != null && sqmV >= PropertySpec.MIN_SQM && sqmV <= PropertySpec.MAX_SQM
    val askingV = asking.toDoubleOrNull()?.takeIf { it > 0 }
    val ready = county != null && sqmValid && bedrooms != null && bathrooms != null && type != null && ber != null

    fun currentSpec() = PropertySpec(
        county = county!!,
        sqm = sqmV!!,
        bedrooms = bedrooms!!,
        bathrooms = bathrooms!!,
        type = type!!,
        ber = BerRating.entries.firstOrNull { it.label == ber },
        askingPrice = askingV,
        address = address.trim().ifBlank { null }
    )

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(scrollState)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        ScreenHeader(
            "Fair-Price Checker",
            "Estimate what a property should cost. To apply for a mortgage, start here: check the property, then use it for your application."
        )

        DropdownField("County", Counties.names, county, { it }, { county = it })
        OutlinedTextField(
            value = address,
            onValueChange = { address = it.take(200) },
            label = { Text("Address (optional)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        NumberField(
            "Size", sqm, { sqm = it }, suffix = "m²",
            error = if (attempted && !sqmValid) {
                "Enter a floor area between ${PropertySpec.MIN_SQM.toInt()} and ${PropertySpec.MAX_SQM.toInt()} m²"
            } else null
        )
        DropdownField("Bedrooms", (1..PropertySpec.MAX_BEDROOMS).toList(), bedrooms, { "$it" }, { bedrooms = it })
        DropdownField("Bathrooms", (0..PropertySpec.MAX_BATHROOMS).toList(), bathrooms, { "$it" }, { bathrooms = it })
        DropdownField("Property type", PropertyType.entries, type, { it.label }, { type = it })
        DropdownField(
            "BER energy rating",
            BerRating.entries.map { it.label } + BER_UNKNOWN,
            ber, { it }, { ber = it }
        )
        NumberField(
            "Asking price (needed to apply)", asking, { asking = it }, prefix = "€",
            error = if (applyAttempted && askingV == null) "Enter the asking price to apply for this property" else null
        )

        if (attempted && !ready) {
            ErrorText("Please fill in every field above (address is optional).")
        }

        Button(
            onClick = {
                attempted = true
                if (ready) viewModel.check(currentSpec())
            },
            enabled = !state.loading,
            modifier = Modifier.fillMaxWidth()
        ) { Text(if (state.loading) "Estimating..." else "Get valuation") }

        ErrorText(state.error)

        val result = state.result
        if (result != null) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Estimated value", style = MaterialTheme.typography.labelLarge)
                    Text(
                        formatEuro(result.estimate),
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.Bold
                    )
                    Text("Likely range ${formatEuro(result.low)} to ${formatEuro(result.high)}")
                    Text("About ${formatEuro(result.pricePerSqm)} per m²")

                    val verdict = result.verdict
                    val diff = result.differencePct
                    if (verdict != null && diff != null) {
                        val direction = if (diff >= 0) "above" else "below"
                        Text(
                            "${verdict.label}: the asking price is ${String.format("%.0f", abs(diff))}% $direction the estimate.",
                            fontWeight = FontWeight.Bold,
                            color = if (verdict == PriceVerdict.OVERPRICED) MaterialTheme.colorScheme.error
                            else MaterialTheme.colorScheme.primary
                        )
                    }
                    Text(
                        "Estimate from a prototype model. Not a formal valuation.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            OutlinedButton(
                onClick = {
                    attempted = true
                    applyAttempted = true
                    if (ready && askingV != null) {
                        viewModel.useForApplication(currentSpec())
                        navController.navigate("LoanApplication")
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) { Text("Use this property for my application") }
        }
    }
}
