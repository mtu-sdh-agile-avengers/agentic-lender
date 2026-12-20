package com.example.alaimobileapp.LoanAndCheckers

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.CountField
import com.example.alaimobileapp.Common.DropdownField
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.HighlightCaption
import com.example.alaimobileapp.Common.HighlightCard
import com.example.alaimobileapp.Common.IconTile
import com.example.alaimobileapp.Common.NumberField
import com.example.alaimobileapp.Common.StepHeader
import com.example.alaimobileapp.Common.formatEuro
import com.example.alaimobileapp.Common.formatEuroShort
import com.example.alaimobileapp.Data.BerRating
import com.example.alaimobileapp.Data.Counties
import com.example.alaimobileapp.Data.PriceVerdict
import com.example.alaimobileapp.Data.PropertySpec
import com.example.alaimobileapp.Data.PropertyType
import com.example.alaimobileapp.Data.ValuationResult
import java.util.Locale
import kotlin.math.abs

private const val BER_UNKNOWN = "Don't know / exempt"

/**
 * Fair-Price Checker, and step 1 of a loan application: the property checked here is the one
 * applied for ("Use for my application"). Shows the form, then the valuation in its place.
 */
@Composable
fun PropertyPriceCheckerScreen(navController: NavHostController, viewModel: PropertyViewModel = viewModel()) {
    // Start from the property already picked for an application (e.g. after "Change")
    val draft = viewModel.draftProperty.value
    var county by rememberSaveable { mutableStateOf(draft?.county) }
    var address by rememberSaveable { mutableStateOf(draft?.address.orEmpty()) }
    var sqm by rememberSaveable { mutableStateOf(draft?.sqm?.toLong()?.toString().orEmpty()) }
    var bedrooms by rememberSaveable { mutableIntStateOf(draft?.bedrooms ?: DEFAULT_BEDROOMS) }
    var bathrooms by rememberSaveable { mutableIntStateOf(draft?.bathrooms ?: DEFAULT_BATHROOMS) }
    var type by rememberSaveable { mutableStateOf(draft?.type) }
    // A BER grade label, or BER_UNKNOWN
    var ber by rememberSaveable { mutableStateOf(draft?.let { it.ber?.label ?: BER_UNKNOWN }) }
    var asking by rememberSaveable { mutableStateOf(draft?.askingPrice?.toLong()?.toString().orEmpty()) }
    var attempted by rememberSaveable { mutableStateOf(false) }
    var applyAttempted by rememberSaveable { mutableStateOf(false) }

    val state by viewModel.state.collectAsState()

    val sqmV = sqm.toDoubleOrNull()
    val sqmValid = sqmV != null && sqmV >= PropertySpec.MIN_SQM && sqmV <= PropertySpec.MAX_SQM
    val askingV = asking.toDoubleOrNull()?.takeIf { it > 0 }
    val chosenCounty = county
    val chosenType = type
    val chosenBer = ber
    val spec = if (chosenCounty != null && sqmV != null && sqmValid && chosenType != null && chosenBer != null) {
        PropertySpec(
            county = chosenCounty,
            sqm = sqmV,
            bedrooms = bedrooms,
            bathrooms = bathrooms,
            type = chosenType,
            ber = BerRating.entries.firstOrNull { it.label == chosenBer },
            askingPrice = askingV,
            address = address.trim().ifBlank { null }
        )
    } else null

    val result = state.result
    if (result != null && spec != null) {
        BackHandler { viewModel.clearResult() }
        ValuationView(
            spec = spec,
            result = result,
            onEdit = { viewModel.clearResult() },
            onUse = {
                if (askingV != null) {
                    viewModel.useForApplication(spec)
                    navController.navigate("LoanApplication")
                } else {
                    // The asking price is only needed to apply: back to the form to add it
                    applyAttempted = true
                    viewModel.clearResult()
                }
            },
            onCheckAnother = {
                viewModel.clearResult()
                county = null
                address = ""
                sqm = ""
                bedrooms = DEFAULT_BEDROOMS
                bathrooms = DEFAULT_BATHROOMS
                type = null
                ber = null
                asking = ""
                attempted = false
                applyAttempted = false
            }
        )
        return
    }

    val missingPrice = applyAttempted && askingV == null
    val scrollState = rememberScrollState()
    // What went wrong is shown at the bottom, next to the button: bring it into view
    LaunchedEffect(state.error, missingPrice) {
        if (state.error != null || missingPrice) scrollState.animateScrollTo(scrollState.maxValue)
    }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(scrollState)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        StepHeader(1, 2, "The property", "Get a fair-price estimate, then use it to apply.")

        Section("Where is it?")
        DropdownField("County", Counties.names, county, { it }, { county = it })
        OutlinedTextField(
            value = address,
            onValueChange = { address = it.take(200) },
            label = { Text("Address (optional)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        Section("What is it like?")
        DropdownField("Property type", PropertyType.entries, type, { it.label }, { type = it })
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            CountField("Bedrooms", bedrooms, 1..PropertySpec.MAX_BEDROOMS, { bedrooms = it }, Modifier.weight(1f))
            CountField("Bathrooms", bathrooms, 0..PropertySpec.MAX_BATHROOMS, { bathrooms = it }, Modifier.weight(1f))
        }
        NumberField(
            "Size", sqm, { sqm = it }, suffix = "m²",
            error = if (attempted && !sqmValid) {
                "Enter a floor area between ${PropertySpec.MIN_SQM.toInt()} and ${PropertySpec.MAX_SQM.toInt()} m²"
            } else null
        )
        DropdownField(
            "BER energy rating",
            BerRating.entries.map { it.label } + BER_UNKNOWN,
            ber, { it }, { ber = it }
        )

        Section("What does it cost?")
        NumberField(
            "Asking price (needed to apply)", asking, { asking = it }, prefix = "€",
            error = if (missingPrice) "Enter the asking price to apply for this property" else null
        )

        if (attempted && spec == null) {
            val missing = listOfNotNull(
                "county".takeIf { county == null },
                "property type".takeIf { type == null },
                "size".takeIf { !sqmValid },
                "BER rating".takeIf { ber == null }
            )
            ErrorText("Still needed: ${missing.joinToString(", ")}.")
        }
        ErrorText(state.error)

        Button(
            onClick = {
                attempted = true
                if (spec != null) viewModel.check(spec)
            },
            enabled = !state.loading,
            modifier = Modifier.fillMaxWidth()
        ) { Text(if (state.loading) "Estimating..." else "Get valuation") }
    }
}

private const val DEFAULT_BEDROOMS = 3
private const val DEFAULT_BATHROOMS = 1

@Composable
private fun Section(title: String) {
    Text(
        title,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.Bold,
        modifier = Modifier.padding(top = 8.dp)
    )
}

/** The valuation, how the asking price compares, and what to do with it. */
@Composable
private fun ValuationView(
    spec: PropertySpec,
    result: ValuationResult,
    onEdit: () -> Unit,
    onUse: () -> Unit,
    onCheckAnother: () -> Unit
) {
    val colors = MaterialTheme.colorScheme
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(spec.label, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                Text(
                    "${spec.bedrooms} bed · ${spec.bathrooms} bath · ${spec.sqm.toInt()} m² · BER ${spec.ber?.label ?: "unknown"}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.onSurfaceVariant
                )
            }
            TextButton(onClick = onEdit) { Text("Edit") }
        }

        HighlightCard {
            HighlightCaption("Estimated value")
            Text(formatEuro(result.estimate), style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
            HighlightCaption("About ${formatEuro(result.pricePerSqm)} per m²")
        }

        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    if (spec.askingPrice != null) "How the price compares" else "Likely range",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
                PriceRange(result.low, result.high, spec.askingPrice)
                Text(
                    "Likely range ${formatEuro(result.low)} to ${formatEuro(result.high)}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.onSurfaceVariant
                )
            }
        }

        val verdict = result.verdict
        val difference = result.differencePct
        if (verdict != null && difference != null) {
            val overpriced = verdict == PriceVerdict.OVERPRICED
            Card(Modifier.fillMaxWidth()) {
                Row(
                    Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    IconTile(rememberVectorPainter(if (overpriced) Icons.Default.Warning else Icons.Default.Check), size = 40.dp)
                    Column {
                        Text(
                            verdict.label,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            color = if (overpriced) colors.error else colors.onSurface
                        )
                        Text(
                            "The asking price is ${String.format(Locale.UK, "%.0f", abs(difference))}% " +
                                "${if (difference >= 0) "above" else "below"} the estimate",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.onSurfaceVariant
                        )
                    }
                }
            }
        }

        Text(
            result.disclaimer,
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant
        )
        Button(onClick = onUse, modifier = Modifier.fillMaxWidth()) {
            Text(if (spec.askingPrice != null) "Use for my application" else "Add the asking price to apply")
        }
        OutlinedButton(onClick = onCheckAnother, modifier = Modifier.fillMaxWidth()) { Text("Check another property") }
    }
}

/** The likely range as a bar, with the asking price marked on it (or next to it, if outside). */
@Composable
private fun PriceRange(low: Double, high: Double, asking: Double?) {
    val colors = MaterialTheme.colorScheme
    val from = minOf(low, asking ?: low)
    val to = maxOf(high, asking ?: high)
    val width = (to - from).takeIf { it > 0 } ?: return

    val position = asking?.let { BiasAlignment((2 * (it - from) / width - 1).toFloat(), 0f) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (asking != null && position != null) {
            Box(Modifier.fillMaxWidth(), contentAlignment = position) {
                Text(
                    "Asking ${formatEuroShort(asking)}",
                    style = MaterialTheme.typography.labelMedium,
                    color = colors.onSecondaryContainer
                )
            }
        }
        Box(Modifier.fillMaxWidth().height(24.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.fillMaxWidth().height(8.dp).background(colors.surfaceVariant, CircleShape))
            Row(Modifier.fillMaxWidth()) {
                if (low > from) Box(Modifier.weight(((low - from) / width).toFloat()))
                Box(Modifier.weight(((high - low) / width).toFloat()).height(8.dp).background(colors.tertiary, CircleShape))
                if (to > high) Box(Modifier.weight(((to - high) / width).toFloat()))
            }
            if (position != null) {
                Box(Modifier.fillMaxSize(), contentAlignment = position) {
                    Box(Modifier.size(width = 5.dp, height = 24.dp).background(colors.onSecondaryContainer, CircleShape))
                }
            }
        }
    }
}
