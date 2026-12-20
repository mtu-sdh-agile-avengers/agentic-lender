package com.example.alaimobileapp.Common

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.example.alaimobileapp.Data.LoanApplicationData
import com.example.alaimobileapp.Data.RiskTier
import com.example.alaimobileapp.R
import java.util.Locale
import kotlin.math.roundToInt

/** "€290k", "€1.25m": for places too narrow for the full amount. */
fun formatEuroShort(value: Double): String = when {
    value >= 999_500 -> "€" + String.format(Locale.UK, "%.2f", value / 1_000_000).trimEnd('0').trimEnd('.') + "m"
    value >= 1_000 -> "€${(value / 1_000).roundToInt()}k"
    else -> formatEuro(value)
}

/** "Bríd Borrower" -> "BB" */
fun initials(name: String?): String {
    val words = name.orEmpty().split(' ').filter { it.isNotBlank() }
    return listOfNotNull(words.firstOrNull(), words.drop(1).lastOrNull()).joinToString("") { it.take(1).uppercase() }
}

/** Round picture stand-in with the person's initials. */
@Composable
fun Avatar(name: String?, modifier: Modifier = Modifier, size: Dp = 44.dp) {
    Box(
        modifier.size(size).background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        Text(
            initials(name).ifEmpty { "?" },
            style = MaterialTheme.typography.titleSmall,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onPrimaryContainer
        )
    }
}

/** Icon on a tinted square. */
@Composable
fun IconTile(icon: Painter, modifier: Modifier = Modifier, size: Dp = 44.dp) {
    Box(
        modifier.size(size).background(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.shapes.small),
        contentAlignment = Alignment.Center
    ) {
        Icon(
            icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onPrimaryContainer,
            modifier = Modifier.size(size / 2)
        )
    }
}

/** Small rounded label, e.g. "Now". */
@Composable
fun Pill(
    text: String,
    modifier: Modifier = Modifier,
    container: Color = MaterialTheme.colorScheme.primaryContainer,
    content: Color = MaterialTheme.colorScheme.onPrimaryContainer
) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = content,
        modifier = modifier
            .background(container, CircleShape)
            .padding(horizontal = 10.dp, vertical = 3.dp)
    )
}

/** Tappable row: icon, title, description, an optional value and an arrow. */
@Composable
fun ActionRow(icon: Painter, title: String, subtitle: String, trailing: String? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        IconTile(icon, size = 40.dp)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if (trailing != null) {
            Text(
                trailing,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSecondaryContainer
            )
        }
        Icon(
            Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

/** The AI's approval chance as a ring; a clock until the application is assessed. */
@Composable
fun ChanceRing(app: LoanApplicationData, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    val tier = app.riskTier
    if (tier == null) {
        Box(modifier.size(56.dp).background(colors.surfaceVariant, CircleShape), contentAlignment = Alignment.Center) {
            Icon(painterResource(R.drawable.ic_schedule), contentDescription = null, tint = colors.onSurfaceVariant)
        }
        return
    }
    val chance = app.approvalChancePercent
    Box(modifier.size(56.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(
            progress = { ((chance ?: 0.0) / 100.0).toFloat() },
            color = when (tier) {
                RiskTier.LOW -> colors.primary
                RiskTier.MEDIUM -> Amber
                RiskTier.HIGH -> colors.error
            },
            trackColor = colors.surfaceVariant,
            strokeWidth = 5.dp,
            modifier = Modifier.size(56.dp)
        )
        Text(
            chance?.let { "${it.roundToInt()}%" } ?: tier.approvalLikelihood,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold
        )
    }
}

private val Amber = Color(0xFFB45309)

/**
 * Picks another application from a menu. [content] is what is always shown (e.g. the current
 * application's name); it gets a down arrow when there is something to choose.
 */
@Composable
fun ApplicationSwitcher(
    applications: List<LoanApplicationData>,
    selectedId: String?,
    caption: (LoanApplicationData) -> String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit
) {
    var open by remember { mutableStateOf(false) }
    val canSwitch = applications.size > 1
    Box(modifier) {
        Row(
            Modifier
                .clip(MaterialTheme.shapes.small)
                .clickable(enabled = canSwitch, onClickLabel = "Switch application") { open = true },
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(Modifier.weight(1f, fill = false)) { content() }
            if (canSwitch) Icon(Icons.Default.KeyboardArrowDown, contentDescription = "Switch application")
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            applications.forEach { app ->
                DropdownMenuItem(
                    text = {
                        Column {
                            Text(app.displayName, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                caption(app),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    },
                    trailingIcon = if (app.id == selectedId) {
                        { Icon(Icons.Default.Check, contentDescription = "Selected") }
                    } else null,
                    onClick = { open = false; onSelect(app.id) }
                )
            }
        }
    }
}
