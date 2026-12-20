package com.example.alaimobileapp.AdditionalFunctions

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavHostController
import com.example.alaimobileapp.Common.DropdownField
import com.example.alaimobileapp.Common.ErrorText
import com.example.alaimobileapp.Common.ExpandableRow
import com.example.alaimobileapp.Common.Pill
import com.example.alaimobileapp.Common.ScreenHeader
import com.example.alaimobileapp.Data.MAX_SUPPORT_DESCRIPTION
import com.example.alaimobileapp.Data.SupportTopic
import com.example.alaimobileapp.Data.supportMessageError
import com.example.alaimobileapp.Data.supportSubjectError

private val faqs = listOf(
    "How is my approval likelihood calculated?" to
        "AL-AI looks at your loan-to-value (LTV), debt-to-income (DTI) and how the loan compares with your income. Lower LTV and DTI mean a higher likelihood.",
    "What is the verification fee for?" to
        "It's the standard charge for reviewing your application. Your application's stages are set by the AI assessment and the underwriter, not by payments.",
    "How accurate is the Fair-Price Checker?" to
        "It gives a quick estimate from an automated model. It isn't a formal valuation; request a fast-track appraisal for that.",
    "Can I change my application after submitting?" to
        "Message your broker from the Broker tab once they have picked up your application, and they can update it for you."
)

@Composable
fun SupportScreen(navController: NavHostController, viewModel: SupportViewModel = viewModel()) {
    val tickets by viewModel.tickets.collectAsState()
    val lastTicket by viewModel.lastTicket.collectAsState()
    val sending by viewModel.sending.collectAsState()
    val error by viewModel.error.collectAsState()
    val loans by viewModel.loansState.collectAsState()

    var topic by rememberSaveable { mutableStateOf(SupportTopic.APPLICATION) }
    var applicationId by rememberSaveable { mutableStateOf<String?>(null) }
    var subject by rememberSaveable { mutableStateOf("") }
    var message by rememberSaveable { mutableStateOf("") }
    var attempted by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) { viewModel.loadApplications() }

    // Default to the application picked elsewhere in the app
    val application = loans.applications.firstOrNull { it.id == applicationId } ?: loans.selected
    val needsApplication = topic.needsApplication
    val missingApplication = needsApplication && application == null
    // Subject and message are sent as one description (AL-Core's limit), with a line break between
    val length = subject.trim().length + message.trim().length +
        if (subject.isNotBlank() && message.isNotBlank()) 2 else 0
    val subjectError = supportSubjectError(subject)
    val messageError = supportMessageError(message, length)
    // Errors appear after the first try to send; a message that is too long is flagged straight away
    val shownMessageError = messageError.takeIf { attempted || length > MAX_SUPPORT_DESCRIPTION }

    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        ScreenHeader("How can we help?")

        Text("Common questions", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Card(Modifier.fillMaxWidth()) {
            faqs.forEachIndexed { index, (question, answer) ->
                if (index > 0) HorizontalDivider(Modifier.padding(horizontal = 16.dp))
                ExpandableRow(question) {
                    Text(
                        answer,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }

        Text(
            "Send us a message",
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.padding(top = 8.dp)
        )

        val confirmation = lastTicket
        if (confirmation != null) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("Request ${confirmation.ref} received ✓", fontWeight = FontWeight.Bold)
                    Text(confirmation.topic.autoReply, style = MaterialTheme.typography.bodyMedium)
                }
            }
            Button(onClick = { viewModel.dismissConfirmation() }, modifier = Modifier.fillMaxWidth()) {
                Text("Send another message")
            }
        } else {
            DropdownField("Topic", SupportTopic.entries, topic, { it.label }, { topic = it })
            if (needsApplication) {
                if (loans.loaded && loans.applications.isEmpty()) {
                    Text(
                        "You have no loan applications yet. Pick another topic, or start an application first.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = if (attempted) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    DropdownField(
                        "Which application?",
                        loans.applications,
                        application,
                        { it.displayName },
                        { applicationId = it.id },
                        error = if (attempted && missingApplication) "Choose the application this is about" else null
                    )
                }
            }
            OutlinedTextField(
                value = subject,
                onValueChange = { subject = it.take(120) },
                label = { Text("Subject") },
                singleLine = true,
                isError = attempted && subjectError != null,
                supportingText = if (attempted) subjectError?.let { { Text(it) } } else null,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
                modifier = Modifier.fillMaxWidth()
            )
            // No maxLines: the box grows with every new line of the message
            OutlinedTextField(
                value = message,
                onValueChange = { message = it.take(MAX_SUPPORT_DESCRIPTION) },
                label = { Text("Message") },
                minLines = 2,
                isError = shownMessageError != null,
                supportingText = {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(shownMessageError.orEmpty(), Modifier.weight(1f))
                        Text("$length / $MAX_SUPPORT_DESCRIPTION")
                    }
                },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth()
            )
            ErrorText(error)
            Button(
                onClick = {
                    attempted = true
                    if (subjectError == null && messageError == null && !missingApplication) {
                        viewModel.submit(topic, subject, message, application) {
                            subject = ""
                            message = ""
                            attempted = false
                        }
                    }
                },
                enabled = !sending,
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (sending) "Sending..." else "Send message") }
        }

        if (tickets.isNotEmpty()) {
            Text(
                "Sent since you signed in",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(top = 8.dp)
            )
            tickets.forEach { t ->
                Card(Modifier.fillMaxWidth()) {
                    Row(
                        Modifier.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(t.subject, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                            Text(
                                listOfNotNull(t.ref, t.topic.label, t.applicationLabel).joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Pill(t.status.replaceFirstChar { it.uppercase() })
                    }
                }
            }
        }
    }
}
