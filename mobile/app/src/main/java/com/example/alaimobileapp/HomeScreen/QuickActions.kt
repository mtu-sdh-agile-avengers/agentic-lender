package com.example.alaimobileapp.HomeScreen

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.IconTile
import com.example.alaimobileapp.R

/** A shortcut on Home: a one-word title, and what it does for screen readers. */
private data class QuickAction(
    val title: String,
    val description: String,
    val icon: @Composable () -> Painter,
    val route: String
)

private val QUICK_ACTIONS = listOf(
    QuickAction("Budget", "Plan my budget", { painterResource(R.drawable.ic_calculate) }, "BorrowAmountEstimator"),
    QuickAction("Property", "Check a property", { rememberVectorPainter(Icons.Default.Home) }, "PropertyPriceChecker"),
    QuickAction("Broker", "Talk to a broker", { painterResource(R.drawable.ic_chat) }, "BrokerContact"),
    QuickAction("Pay", "Make a payment", { painterResource(R.drawable.ic_credit_card) }, "MakePayment")
)

/** Small shortcuts in one row, under the applications on Home. */
@Composable
fun QuickActionsRow(navController: NavHostController, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth()) {
        QUICK_ACTIONS.forEach { action ->
            Column(
                Modifier
                    .weight(1f)
                    .clip(MaterialTheme.shapes.small)
                    .clickable(onClickLabel = action.description) { navController.navigate(action.route) }
                    .padding(vertical = 8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                IconTile(action.icon(), size = 48.dp)
                Text(action.title, style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}
