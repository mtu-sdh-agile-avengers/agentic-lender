package com.example.alaimobileapp.LoginRegister

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Home
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.IconTile
import com.example.alaimobileapp.R

/** First screen: what the app does, then create an account or log in. */
@Composable
fun LoginRegister(navController: NavHostController) {
    Column(Modifier.fillMaxSize().padding(24.dp)) {
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            IconTile(rememberVectorPainter(Icons.Default.Home), size = 88.dp)
            Text("AL Mobile", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
            Text(
                "Your mortgage, from first estimate to funding",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center
            )
            Card(Modifier.fillMaxWidth().padding(top = 12.dp)) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Feature(painterResource(R.drawable.ic_calculate), "See what you can borrow")
                    Feature(rememberVectorPainter(Icons.Default.Home), "Check a property's fair price")
                    Feature(rememberVectorPainter(Icons.Default.Check), "Track your application")
                }
            }
        }

        Button(onClick = { navController.navigate("Register") }, modifier = Modifier.fillMaxWidth().padding(top = 16.dp)) {
            Text("Create account")
        }
        OutlinedButton(onClick = { navController.navigate("Login") }, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
            Text("Log in")
        }
    }
}

@Composable
private fun Feature(icon: Painter, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        IconTile(icon, size = 40.dp)
        Text(text, style = MaterialTheme.typography.bodyLarge)
    }
}
