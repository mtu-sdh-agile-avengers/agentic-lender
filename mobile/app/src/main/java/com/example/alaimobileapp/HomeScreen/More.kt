package com.example.alaimobileapp.HomeScreen

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ActionRow
import com.example.alaimobileapp.Common.Avatar
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Data.AppContainer
import com.example.alaimobileapp.R

/** The signed-in user, everything that has no tab of its own, and sign out. */
@Composable
fun MoreScreen(navController: NavHostController) {
    val user by AppContainer.auth.currentUser.collectAsState()

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        ScreenHeader("More")

        user?.let {
            Card(Modifier.fillMaxWidth()) {
                Row(
                    Modifier.padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Avatar(it.name, size = 52.dp)
                    Column {
                        Text(it.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text(
                            it.email,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }

        Group("Tools") {
            ActionRow(rememberVectorPainter(Icons.Default.Home), "Check a property", "Estimate what it's worth") {
                navController.navigate("PropertyPriceChecker")
            }
            ActionRow(painterResource(R.drawable.ic_calculate), "Borrowing estimator", "See how much you could borrow") {
                navController.navigate("BorrowAmountEstimator")
            }
            ActionRow(painterResource(R.drawable.ic_credit_card), "Payments", "Fees and receipts") {
                navController.navigate("MakePayment")
            }
        }

        Group("Help") {
            ActionRow(painterResource(R.drawable.ic_help), "Support", "Ask us a question") {
                navController.navigate("Support")
            }
            ActionRow(rememberVectorPainter(Icons.Default.Star), "Leave a review", "Rate your experience") {
                navController.navigate("MakeReview")
            }
        }

        Card(
            onClick = {
                AppContainer.signOut()
                navController.navigate("LoginRegister") {
                    popUpTo(navController.graph.id) { inclusive = true }
                }
            },
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                Modifier.fillMaxWidth().padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)
            ) {
                val red = MaterialTheme.colorScheme.error
                Icon(Icons.AutoMirrored.Filled.ExitToApp, contentDescription = null, tint = red, modifier = Modifier.size(20.dp))
                Text("Sign out", color = red, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun Group(title: String, content: @Composable ColumnScope.() -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            title,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 4.dp)
        )
        Card(Modifier.fillMaxWidth()) { Column(Modifier.padding(vertical = 4.dp), content = content) }
    }
}
