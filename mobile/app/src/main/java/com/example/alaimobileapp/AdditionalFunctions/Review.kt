package com.example.alaimobileapp.AdditionalFunctions

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.IconTile
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Data.MAX_REVIEW_COMMENT

private val RATING_LABELS = listOf("Tap a star to rate", "Bad", "Poor", "Okay", "Good", "Excellent")

@Composable
fun MakeReviewScreen(navController: NavHostController, viewModel: ReviewViewModel = viewModel()) {
    val reviews by viewModel.reviews.collectAsState()
    val submitted by viewModel.submitted.collectAsState()
    val sending by viewModel.sending.collectAsState()
    val error by viewModel.error.collectAsState()

    var rating by rememberSaveable { mutableIntStateOf(0) }
    var comment by rememberSaveable { mutableStateOf("") }
    var attempted by rememberSaveable { mutableStateOf(false) }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        ScreenHeader("Leave a review", "How was your experience with AL Mobile?")

        if (submitted) {
            Card(Modifier.fillMaxWidth()) {
                Column(
                    Modifier.fillMaxWidth().padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    IconTile(rememberVectorPainter(Icons.Default.Check), size = 64.dp)
                    Text("Thank you for your review", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text("Your feedback helps us improve.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Button(onClick = { viewModel.reset() }, modifier = Modifier.fillMaxWidth()) {
                Text("Write another review")
            }
        } else {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.fillMaxWidth().padding(vertical = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Row {
                        (1..5).forEach { star ->
                            IconButton(onClick = { rating = star }, modifier = Modifier.size(56.dp)) {
                                Icon(
                                    Icons.Default.Star,
                                    contentDescription = "$star star${if (star > 1) "s" else ""}",
                                    tint = if (star <= rating) MaterialTheme.colorScheme.primary
                                    else MaterialTheme.colorScheme.outlineVariant,
                                    modifier = Modifier.size(44.dp)
                                )
                            }
                        }
                    }
                    Text(
                        RATING_LABELS[rating],
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = if (rating > 0) FontWeight.Bold else FontWeight.Normal,
                        color = if (rating > 0) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            // No maxLines: the box grows with the text
            OutlinedTextField(
                value = comment,
                onValueChange = { comment = it.take(MAX_REVIEW_COMMENT) },
                label = { Text("Tell us more (optional)") },
                minLines = 3,
                supportingText = { Text("${comment.length} / $MAX_REVIEW_COMMENT") },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth()
            )
            if (attempted && rating == 0) ErrorText("Choose a star rating first.")
            ErrorText(error)
            Button(
                onClick = {
                    attempted = true
                    if (rating > 0) {
                        viewModel.submit(rating, comment) {
                            rating = 0
                            comment = ""
                            attempted = false
                        }
                    }
                },
                enabled = !sending,
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (sending) "Sending..." else "Submit review") }
        }

        if (reviews.isNotEmpty()) {
            Text(
                "Sent since you signed in",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(top = 8.dp)
            )
            reviews.forEach { r ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("★".repeat(r.rating) + "☆".repeat(5 - r.rating), color = MaterialTheme.colorScheme.primary)
                        if (!r.comment.isNullOrBlank()) Text(r.comment, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }
        }
    }
}
