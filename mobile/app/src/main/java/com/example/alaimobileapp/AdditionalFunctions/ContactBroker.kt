package com.example.alaimobileapp.AdditionalFunctions

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.ApplicationSwitcher
import com.example.alaimobileapp.Common.Avatar
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.IconTile
import com.example.alaimobileapp.Data.ChatMessage
import com.example.alaimobileapp.Data.MAX_CHAT_MESSAGE_LENGTH
import com.example.alaimobileapp.Data.StaffRole
import com.example.alaimobileapp.R
import java.text.SimpleDateFormat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Date
import java.util.Locale
import kotlinx.coroutines.delay

/** How often the open chat checks for new messages (AL-Core has no push yet). */
private const val POLL_MILLIS = 5_000L

/**
 * Chat with the broker (or bank officer) handling one of the borrower's applications.
 * A conversation exists per application, and only once a broker has claimed it.
 */
@Composable
fun BrokerContactScreen(navController: NavHostController, viewModel: BrokerViewModel = viewModel()) {
    val loans by viewModel.loansState.collectAsState()
    val state by viewModel.state.collectAsState()
    var draft by rememberSaveable { mutableStateOf("") }
    val listState = rememberLazyListState()

    LaunchedEffect(Unit) { viewModel.refreshApplications() }
    // Start on the application picked elsewhere (Home / Application screen)
    val initial = loans.selected?.id
    LaunchedEffect(initial) {
        if (initial != null && viewModel.state.value.applicationId == null) viewModel.open(initial)
    }
    // Check for replies while the conversation is on screen
    val conversationId = state.conversation?.id
    LaunchedEffect(conversationId) {
        if (conversationId == null) return@LaunchedEffect
        while (true) {
            delay(POLL_MILLIS)
            viewModel.poll()
        }
    }
    LaunchedEffect(state.messages.size) {
        if (state.messages.isNotEmpty()) listState.animateScrollToItem(state.messages.lastIndex)
    }

    val application = loans.applications.firstOrNull { it.id == state.applicationId }
    val conversation = state.conversation
    val staffTitle = StaffRole.title(conversation?.interlocutorRole, state.withOfficer)

    Column(Modifier.fillMaxSize()) {
        Column(
            Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (conversation?.interlocutorName != null) Avatar(conversation.interlocutorName)
                else IconTile(painterResource(R.drawable.ic_chat))
                Column(Modifier.weight(1f)) {
                    Text(
                        conversation?.interlocutorName ?: if (state.withOfficer) "Your bank officer" else "Your broker",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        staffTitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            if (application != null) {
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer
                ) {
                    ApplicationSwitcher(
                        applications = loans.applications,
                        selectedId = application.id,
                        caption = { if (it.brokerId != null) "Broker assigned" else "No broker yet" },
                        onSelect = { viewModel.open(it) }
                    ) {
                        Text(
                            "About ${application.displayName}",
                            style = MaterialTheme.typography.labelLarge,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 12.dp)
                        )
                    }
                }
            }
            // A bank officer can be messaged too once one is assigned
            if (application?.bankOfficerId != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = !state.withOfficer,
                        onClick = { viewModel.open(application.id, withOfficer = false) },
                        label = { Text("Broker") }
                    )
                    FilterChip(
                        selected = state.withOfficer,
                        onClick = { viewModel.open(application.id, withOfficer = true) },
                        label = { Text("Bank officer") }
                    )
                }
            }
            if (state.loading || (loans.loading && !loans.loaded)) {
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        }

        when {
            loans.loaded && loans.applications.isEmpty() -> NoApplicationCard(
                onStart = { navController.navigate("PropertyPriceChecker") },
                modifier = Modifier.weight(1f)
            )
            state.noStaff -> NoStaffCard(
                withOfficer = state.withOfficer,
                onRetry = { state.applicationId?.let { viewModel.open(it, state.withOfficer, force = true) } },
                onSupport = { navController.navigate("Support") },
                modifier = Modifier.weight(1f)
            )
            else -> LazyColumn(
                state = listState,
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (conversation != null && state.messages.isEmpty() && !state.loading) {
                    item(key = "empty") {
                        Text(
                            "No messages yet. Ask your ${staffTitle.lowercase()} anything about this application.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                itemsIndexed(state.messages, key = { _, message -> message.id }) { index, message ->
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val day = dayOf(message.timestamp)
                        if (index == 0 || dayOf(state.messages[index - 1].timestamp) != day) DayLabel(day)
                        MessageBubble(message)
                    }
                }
            }
        }

        ErrorText(state.error, Modifier.padding(horizontal = 16.dp))

        if (conversation != null && !state.noStaff) {
            // Fills in the message, so it can still be changed before sending
            if (draft.isBlank()) {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(SUGGESTIONS) { question -> SuggestionChip(onClick = { draft = question }, label = { Text(question) }) }
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(start = 16.dp, end = 12.dp, top = 4.dp, bottom = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it.take(MAX_CHAT_MESSAGE_LENGTH) },
                    placeholder = { Text("Message your ${staffTitle.lowercase()}") },
                    modifier = Modifier.weight(1f),
                    shape = MaterialTheme.shapes.large,
                    colors = OutlinedTextFieldDefaults.colors(
                        unfocusedContainerColor = MaterialTheme.colorScheme.surfaceContainerLow,
                        focusedContainerColor = MaterialTheme.colorScheme.surfaceContainerLow
                    ),
                    maxLines = 4
                )
                if (state.sending) {
                    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                    }
                } else {
                    FilledIconButton(
                        onClick = { viewModel.send(draft) { draft = "" } },
                        enabled = draft.isNotBlank(),
                        modifier = Modifier.size(48.dp)
                    ) {
                        Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Send")
                    }
                }
            }
        }
    }
}

@Composable
private fun NoApplicationCard(onStart: () -> Unit, modifier: Modifier = Modifier) {
    Column(modifier.fillMaxWidth().padding(16.dp)) {
        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("No application yet", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    "A broker is assigned once you apply. Start with the property you want to buy.",
                    style = MaterialTheme.typography.bodyMedium
                )
                Button(onClick = onStart, modifier = Modifier.fillMaxWidth()) { Text("Start loan application") }
            }
        }
    }
}

/** Shown until somebody is assigned to the application. */
@Composable
private fun NoStaffCard(withOfficer: Boolean, onRetry: () -> Unit, onSupport: () -> Unit, modifier: Modifier = Modifier) {
    Column(
        modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 32.dp, vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        IconTile(painterResource(R.drawable.ic_schedule), size = 72.dp)
        Text(
            if (withOfficer) "No bank officer assigned yet" else "No broker assigned yet",
            style = MaterialTheme.typography.titleLarge,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center
        )
        Text(
            if (withOfficer) "A bank officer is assigned when your application reaches underwriting."
            else "A broker will pick up your application soon. Once they do, you can message them here.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center
        )
        Button(onClick = onRetry, modifier = Modifier.fillMaxWidth()) { Text("Check again") }
        TextButton(onClick = onSupport) { Text("Ask support instead") }
    }
}

private val SUGGESTIONS = listOf("How long will it take?", "What happens next?", "Do you need anything from me?")

private fun dayOf(millis: Long): LocalDate = Instant.ofEpochMilli(millis).atZone(ZoneId.systemDefault()).toLocalDate()

@Composable
private fun DayLabel(day: LocalDate) {
    val today = LocalDate.now()
    Text(
        when (day) {
            today -> "Today"
            today.minusDays(1) -> "Yesterday"
            else -> day.format(DateTimeFormatter.ofPattern("d MMM yyyy"))
        },
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp)
    )
}

@Composable
private fun MessageBubble(message: ChatMessage) {
    val colors = MaterialTheme.colorScheme
    val mine = message.fromUser
    val time = remember(message.timestamp) {
        SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(message.timestamp))
    }
    Box(Modifier.fillMaxWidth(), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
        Surface(
            shape = RoundedCornerShape(
                topStart = 20.dp,
                topEnd = 20.dp,
                bottomStart = if (mine) 20.dp else 4.dp,
                bottomEnd = if (mine) 4.dp else 20.dp
            ),
            color = if (mine) colors.secondary else colors.surfaceContainerLow,
            contentColor = if (mine) colors.onSecondary else colors.onSurface,
            border = if (mine) null else BorderStroke(1.dp, colors.outlineVariant),
            modifier = Modifier.widthIn(max = 300.dp)
        ) {
            Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                Text(message.text, style = MaterialTheme.typography.bodyMedium)
                Text(
                    time,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (mine) colors.onSecondary.copy(alpha = 0.8f) else colors.onSurfaceVariant
                )
            }
        }
    }
}
