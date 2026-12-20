package com.example.alaimobileapp.Common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import java.util.Locale

fun formatEuro(value: Double): String = String.format(Locale.UK, "€%,.0f", value)
fun formatPercent(value: Double): String = String.format(Locale.UK, "%.0f%%", value)

@Composable
fun ScreenHeader(title: String, subtitle: String? = null, modifier: Modifier = Modifier) {
    Column(modifier) {
        Text(title, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        if (subtitle != null) {
            Text(
                subtitle,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
fun ErrorText(message: String?, modifier: Modifier = Modifier) {
    if (message != null) {
        Text(
            message,
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodyMedium,
            modifier = modifier
        )
    }
}

@Composable
fun NumberField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    prefix: String? = null,
    suffix: String? = null,
    isDecimal: Boolean = true,
    error: String? = null
) {
    OutlinedTextField(
        value = value,
        onValueChange = { input ->
            onValueChange(input.filter { c -> c.isDigit() || (isDecimal && c == '.') })
        },
        label = { Text(label) },
        singleLine = true,
        prefix = if (prefix != null) {
            { Text(prefix) }
        } else null,
        suffix = if (suffix != null) {
            { Text(suffix) }
        } else null,
        isError = error != null,
        supportingText = if (error != null) {
            { Text(error) }
        } else null,
        keyboardOptions = KeyboardOptions(
            keyboardType = if (isDecimal) KeyboardType.Decimal else KeyboardType.Number
        ),
        modifier = modifier.fillMaxWidth()
    )
}

@Composable
fun <T> DropdownField(
    label: String,
    options: List<T>,
    selected: T?,
    optionLabel: (T) -> String,
    onSelected: (T) -> Unit,
    modifier: Modifier = Modifier,
    error: String? = null
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier.fillMaxWidth()) {
        OutlinedTextField(
            value = selected?.let(optionLabel) ?: "",
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            trailingIcon = { Icon(Icons.Default.ArrowDropDown, contentDescription = null) },
            isError = error != null,
            supportingText = error?.let { { Text(it) } },
            modifier = Modifier.fillMaxWidth()
        )

        Box(
            Modifier
                .matchParentSize()
                .clickable(role = Role.DropdownList) { expanded = true }
                .semantics { contentDescription = label }
        )
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { option ->
                DropdownMenuItem(
                    text = { Text(optionLabel(option)) },
                    onClick = {
                        onSelected(option)
                        expanded = false
                    }
                )
            }
        }
    }
}

@Composable
fun StatCard(title: String, value: String, modifier: Modifier = Modifier, caption: String? = null) {
    Card(modifier) {
        Column(Modifier.padding(16.dp)) {
            Text(title, style = MaterialTheme.typography.labelLarge)
            Text(value, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            if (caption != null) {
                Text(
                    caption,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}


@Composable
fun LoanStepper(stepsDone: Int, modifier: Modifier = Modifier) {
    val labels = listOf("Application", "Verification", "Review", "Decision")
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        labels.forEachIndexed { index, label ->
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                    when {
                        index < stepsDone -> Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(28.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    Icons.Default.Check,
                                    contentDescription = "$label done",
                                    tint = MaterialTheme.colorScheme.onPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                        index == stepsDone -> CircularProgressIndicator(
                            modifier = Modifier.size(24.dp),
                            strokeWidth = 2.dp
                        )
                        else -> Surface(
                            shape = CircleShape,
                            color = Color.Transparent,
                            border = BorderStroke(2.dp, MaterialTheme.colorScheme.outline),
                            modifier = Modifier.size(24.dp)
                        ) {}
                    }
                }
                Text(label, style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

/** How a row of the stage tracker is drawn. */
enum class StageState {
    /** Reached: tick */
    DONE,
    /** In progress now: outlined */
    ACTIVE,
    /** Not reached yet: grey */
    PENDING,
    /** Never reached because the application closed: grey, struck through */
    SKIPPED,
    /** The application ended badly here (declined, withdrawn): cross */
    STOPPED
}

/** One row of the stage tracker: a label, a note on the right (date, "Now"...), its state and an optional second line. */
data class Stage(val label: String, val note: String, val state: StageState, val detail: String? = null)

/**
 * Vertical stage tracker (as in the wireframe): done stages get a tick, the current one
 * is outlined, later ones are grey; an application that stopped ends in a cross.
 */
@Composable
fun StageTracker(stages: List<Stage>, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Column(modifier.fillMaxWidth()) {
        stages.forEachIndexed { index, stage ->
            val state = stage.state
            val last = index == stages.lastIndex
            Row(Modifier.fillMaxWidth().heightIn(min = if (last) 32.dp else 60.dp).height(IntrinsicSize.Min)) {
                Column(Modifier.width(32.dp).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Surface(
                        shape = CircleShape,
                        color = when (state) {
                            StageState.DONE -> colors.primary
                            StageState.STOPPED -> colors.error
                            StageState.ACTIVE -> colors.secondaryContainer
                            else -> colors.surfaceContainerLowest
                        },
                        border = when (state) {
                            StageState.ACTIVE -> BorderStroke(2.dp, colors.primary)
                            StageState.PENDING, StageState.SKIPPED -> BorderStroke(1.dp, colors.outlineVariant)
                            else -> null
                        },
                        modifier = Modifier.size(32.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            when (state) {
                                StageState.DONE -> Icon(
                                    Icons.Default.Check,
                                    contentDescription = "${stage.label} done",
                                    tint = colors.onPrimary,
                                    modifier = Modifier.size(16.dp)
                                )
                                StageState.STOPPED -> Icon(
                                    Icons.Default.Close,
                                    contentDescription = stage.label,
                                    tint = colors.onError,
                                    modifier = Modifier.size(16.dp)
                                )
                                else -> Box(
                                    Modifier
                                        .size(6.dp)
                                        .background(if (state == StageState.ACTIVE) colors.primary else colors.outline, CircleShape)
                                )
                            }
                        }
                    }
                    if (index < stages.lastIndex) {
                        Box(
                            Modifier
                                .width(1.dp)
                                .weight(1f)
                                .background(if (state == StageState.DONE) colors.primary else colors.outlineVariant)
                        )
                    }
                }
                Spacer(Modifier.width(16.dp))
                Row(
                    Modifier.weight(1f).padding(top = 6.dp, bottom = if (last) 0.dp else 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            stage.label,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.SemiBold,
                            textDecoration = if (state == StageState.SKIPPED) TextDecoration.LineThrough else null,
                            color = when (state) {
                                StageState.ACTIVE -> colors.onSecondaryContainer
                                StageState.STOPPED -> colors.error
                                StageState.PENDING, StageState.SKIPPED -> colors.onSurfaceVariant
                                else -> colors.onSurface
                            }
                        )
                        stage.detail?.let {
                            Text(it, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                        }
                    }
                    if (state == StageState.ACTIVE) Pill(stage.note)
                    else Text(stage.note, style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                }
            }
        }
    }
}

fun formatDate(millis: Long): String =
    java.text.SimpleDateFormat("d MMM", Locale.UK).format(java.util.Date(millis))
