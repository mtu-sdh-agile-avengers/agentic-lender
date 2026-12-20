package com.example.alaimobileapp.Common

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.example.alaimobileapp.R

/** Arrow at the top left of a screen without a bottom bar. */
@Composable
fun BackArrow(onClick: () -> Unit) {
    // Lines the arrow itself up with the text below, not its touch area
    IconButton(onClick = onClick, modifier = Modifier.offset(x = (-12).dp)) {
        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
    }
}

/** Password input with an eye button to show what was typed. */
@Composable
fun PasswordField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    supportingText: String? = null,
    imeAction: ImeAction = ImeAction.Done
) {
    var visible by rememberSaveable { mutableStateOf(false) }
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        trailingIcon = {
            // Can't take focus, so "Next" on the keyboard goes to the next field instead of this button
            IconButton(onClick = { visible = !visible }, modifier = Modifier.focusProperties { canFocus = false }) {
                Icon(
                    painterResource(if (visible) R.drawable.ic_visibility_off else R.drawable.ic_visibility),
                    contentDescription = if (visible) "Hide password" else "Show password"
                )
            }
        },
        supportingText = supportingText?.let { { Text(it) } },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = imeAction),
        modifier = modifier.fillMaxWidth()
    )
}

/** Heading of one step of an application: "Step 1 of 2", a title and a progress bar. */
@Composable
fun StepHeader(step: Int, total: Int, title: String, subtitle: String? = null) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            "Step $step of $total",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        ScreenHeader(title, subtitle)
        LinearProgressIndicator(
            progress = { step / total.toFloat() },
            trackColor = MaterialTheme.colorScheme.outlineVariant,
            drawStopIndicator = {},
            modifier = Modifier.fillMaxWidth()
        )
    }
}

/** A small number picked with minus and plus buttons. */
@Composable
fun CountField(label: String, value: Int, range: IntRange, onValueChange: (Int) -> Unit, modifier: Modifier = Modifier) {
    Card(modifier) {
        Column(Modifier.padding(top = 10.dp, bottom = 2.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                label,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { onValueChange(value - 1) }, enabled = value > range.first) {
                    Icon(painterResource(R.drawable.ic_remove), contentDescription = "Fewer ${label.lowercase()}")
                }
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    Text("$value", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                IconButton(onClick = { onValueChange(value + 1) }, enabled = value < range.last) {
                    Icon(Icons.Default.Add, contentDescription = "More ${label.lowercase()}")
                }
            }
        }
    }
}

private const val MIN_TERM = 5f
private const val MAX_TERM = 40f // the API's limit

/** Mortgage term in years. */
@Composable
fun TermSlider(years: Float, onValueChange: (Float) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp)) {
            Row {
                Text("Term", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Text("${years.toInt()} years", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Bold)
            }
            Slider(
                value = years,
                onValueChange = onValueChange,
                valueRange = MIN_TERM..MAX_TERM,
                steps = (MAX_TERM - MIN_TERM).toInt() - 1
            )
        }
    }
}

/** Dark green card for the result that matters most on a screen. */
@Composable
fun HighlightCard(content: @Composable ColumnScope.() -> Unit) {
    Card(
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.secondary,
            contentColor = MaterialTheme.colorScheme.onSecondary
        ),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp), content = content)
    }
}

/** Secondary text inside a [HighlightCard]. */
@Composable
fun HighlightCaption(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSecondary.copy(alpha = 0.8f)
    )
}

/** A heading that shows or hides the text under it. */
@Composable
fun ExpandableRow(title: String, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    var open by rememberSaveable(title) { mutableStateOf(false) }
    Column(
        modifier
            .fillMaxWidth()
            .clickable(onClickLabel = if (open) "Hide" else "Show") { open = !open }
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = if (open) FontWeight.Bold else FontWeight.Medium,
                modifier = Modifier.weight(1f)
            )
            Icon(
                if (open) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        if (open) content()
    }
}
