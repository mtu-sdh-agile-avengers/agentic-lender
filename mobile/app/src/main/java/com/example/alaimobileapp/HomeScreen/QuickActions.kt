package com.example.alaimobileapp.HomeScreen

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Home
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.example.alaimobileapp.R

/** One tile in the Quick Actions grid: icon, title and a short description (as in the wireframe). */
data class QuickAction(
    val title: String,
    val description: String,
    val icon: @Composable () -> Painter,
    val route: String
)

/** The actions shown on Home. Payment only makes sense once there is an application to pay for. */
@Composable
fun homeQuickActions(hasApplications: Boolean): List<QuickAction> = buildList {
    add(QuickAction("Plan my budget", "See what you could borrow", { painterResource(R.drawable.ic_calculate) }, "BorrowAmountEstimator"))
    add(QuickAction("Check a property", "Get a fair-price estimate", { rememberVectorPainter(Icons.Default.Home) }, "PropertyPriceChecker"))
    add(QuickAction("Talk to a broker", "Message your mortgage broker", { rememberVectorPainter(Icons.Default.Email) }, "BrokerContact"))
    if (hasApplications) {
        add(QuickAction("Make a payment", "Verification or fast-track fee", { painterResource(R.drawable.ic_credit_card) }, "MakePayment"))
    } else {
        add(QuickAction("Get support", "Get help or leave a review", { painterResource(R.drawable.ic_chat) }, "Support"))
    }
}

/** "Quick Actions" heading and a two-column grid of tiles. */
@Composable
fun QuickActionsSection(navController: NavHostController, hasApplications: Boolean, modifier: Modifier = Modifier) {
    val actions = homeQuickActions(hasApplications)
    Column(modifier, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
            Text(
                "Quick Actions",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f)
            )
            Text(
                "${actions.size} tools",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        actions.chunked(2).forEach { pair ->
            // IntrinsicSize.Min keeps both tiles in a row the same height
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                pair.forEach { action ->
                    QuickActionTile(action, Modifier.weight(1f).fillMaxHeight()) { navController.navigate(action.route) }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun QuickActionTile(action: QuickAction, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Card(
        onClick = onClick,
        shape = MaterialTheme.shapes.large,
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        modifier = modifier.heightIn(min = 150.dp)
    ) {
        Column(Modifier.fillMaxWidth().fillMaxHeight().padding(16.dp)) {
            Box(
                Modifier
                    .size(44.dp)
                    .background(colors.secondaryContainer, MaterialTheme.shapes.small),
                contentAlignment = Alignment.Center
            ) {
                Icon(action.icon(), contentDescription = null, tint = colors.onSecondaryContainer, modifier = Modifier.size(22.dp))
            }
            Spacer(Modifier.weight(1f).heightIn(min = 20.dp))
            Text(action.title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            Text(
                action.description,
                style = MaterialTheme.typography.bodySmall,
                color = colors.onSurfaceVariant,
                modifier = Modifier.padding(top = 2.dp)
            )
        }
    }
}
