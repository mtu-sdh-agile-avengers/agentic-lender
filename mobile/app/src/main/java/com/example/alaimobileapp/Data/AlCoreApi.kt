package com.example.alaimobileapp.Data

import com.example.alaimobileapp.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.time.Instant
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneOffset
import java.util.concurrent.TimeUnit

/** Profile returned by AL-Core: account data from the token + the profile record in Firestore. */
data class UserProfile(
    val uid: String,
    val email: String,
    val fullName: String?,
    val phone: String?,
    val role: String,
    val emailVerified: Boolean
) {
    companion object {
        const val ROLE_BORROWER = "retail_borrower"

        // AL-Core answers in camelCase; snake_case is the older spelling
        fun fromJson(json: JSONObject) = UserProfile(
            uid = json.getString("uid"),
            email = json.getString("email"),
            fullName = json.optStringOrNull("fullName") ?: json.optStringOrNull("full_name"),
            phone = json.optStringOrNull("phone"),
            role = json.optString("role"),
            emailVerified = json.optBoolean("emailVerified", json.optBoolean("email_verified"))
        )
    }
}

/** An AL-Core error. status = 0 means AL-Core could not be reached at all. */
class AlCoreException(val status: Int, message: String) : Exception(message)

/**
 * HTTP client for AL-Core (the REST API). Every call sends the Firebase ID token as
 * `Authorization: Bearer <token>`; AL-Core verifies it against the same Firebase project.
 */
class AlCoreApi(
    private val baseUrl: String = BuildConfig.AL_API_BASE_URL,
    private val client: OkHttpClient = defaultClient
) {
    // ---------- Users ----------

    /** GET /api/v1/users/me. Throws AlCoreException(404) if the profile does not exist yet. */
    suspend fun getMyProfile(idToken: String): UserProfile =
        call(idToken, Request.Builder().url("$baseUrl/api/v1/users/me").get(), USER_MESSAGES) {
            UserProfile.fromJson(JSONObject(it))
        }

    /** POST /api/v1/users/me. Creates the borrower profile and sets the role claim. */
    suspend fun createMyProfile(idToken: String, fullName: String?, phone: String? = null): UserProfile {
        val body = JSONObject()
            .put("fullName", fullName ?: JSONObject.NULL)
            .put("phone", phone ?: JSONObject.NULL)
            .toString()
            .toRequestBody(JSON)
        return call(idToken, Request.Builder().url("$baseUrl/api/v1/users/me").post(body), USER_MESSAGES) {
            UserProfile.fromJson(JSONObject(it))
        }
    }

    // ---------- Loan applications ----------

    /** GET /api/v1/loan-applications: all of the caller's applications, newest first (every page). */
    suspend fun listLoanApplications(idToken: String): List<LoanApplicationData> {
        val all = mutableListOf<LoanApplicationData>()
        var page = 1
        while (page <= MAX_PAGES) {
            val url = "$baseUrl/api/v1/loan-applications?page=$page&pageSize=$PAGE_SIZE"
            val json = call(idToken, Request.Builder().url(url).get()) { JSONObject(it) }
            val items = json.getJSONArray("items")
            for (i in 0 until items.length()) all += loanApplicationFromJson(items.getJSONObject(i))
            if (!json.optBoolean("hasNext")) break
            page++
        }
        return all
    }

    /** GET /api/v1/loan-applications/{id}: one application, with a summary of its latest AI assessment. */
    suspend fun getLoanApplication(idToken: String, id: String): LoanApplicationData =
        call(idToken, Request.Builder().url("$baseUrl/api/v1/loan-applications/$id").get()) {
            loanApplicationFromJson(JSONObject(it))
        }

    /** POST /api/v1/loan-applications. The server works out loan amount, LTV and status. */
    suspend fun submitLoanApplication(idToken: String, application: NewLoanApplication): LoanApplicationData {
        val p = application.property
        val propertySpec = JSONObject()
            .put("county", p.county)
            .put("floorAreaM2", p.sqm)
            .put("bedrooms", p.bedrooms)
            .put("bathrooms", p.bathrooms)
            .put("propertyType", p.type.apiValue)
            .put("ber", p.ber?.name ?: JSONObject.NULL)
            .put("address", p.address?.takeIf { it.isNotBlank() } ?: JSONObject.NULL)
            .put("askingPrice", p.askingPrice)
        val body = JSONObject()
            .put("annualGrossIncome", application.annualIncome)
            .put("annualDebtRepayments", application.annualDebt)
            .put("deposit", application.deposit)
            .put("termYears", application.termYears)
            .put("firstTimeBuyer", application.firstTimeBuyer)
            .put("propertySpec", propertySpec)
        // TODO(api): send the loan name once AL-Core has a `name` field on loan applications.
        // body.put("name", application.name.trim().ifBlank { JSONObject.NULL })
        return call(
            idToken,
            Request.Builder().url("$baseUrl/api/v1/loan-applications").post(body.toString().toRequestBody(JSON))
        ) { loanApplicationFromJson(JSONObject(it)) }
    }

    /** POST /api/v1/loan-applications/{id}/withdrawal: cancels an open application (status Closed). */
    suspend fun withdrawLoanApplication(idToken: String, id: String): LoanApplicationData =
        call(
            idToken,
            Request.Builder().url("$baseUrl/api/v1/loan-applications/$id/withdrawal").post(ByteArray(0).toRequestBody(JSON))
        ) { loanApplicationFromJson(JSONObject(it)) }

    private fun loanApplicationFromJson(json: JSONObject): LoanApplicationData {
        val spec = json.getJSONObject("propertySpec")
        val history = json.optJSONArray("statusHistory") ?: JSONArray()
        val decision = json.optJSONObject("decision")
        return LoanApplicationData(
            id = json.getString("loanApplicationId"),
            // TODO(api): AL-Core has no `name` yet; this stays null (the property label is shown) until it does
            name = json.optStringOrNull("name"),
            borrowerId = json.getString("borrowerId"),
            annualIncome = json.getDouble("annualGrossIncome"),
            annualDebt = json.getDouble("annualDebtRepayments"),
            deposit = json.getDouble("deposit"),
            termYears = json.getInt("termYears"),
            firstTimeBuyer = json.optBoolean("firstTimeBuyer"),
            property = PropertySpec(
                county = spec.getString("county").trim(),
                sqm = spec.getDouble("floorAreaM2"),
                bedrooms = spec.getInt("bedrooms"),
                bathrooms = spec.getInt("bathrooms"),
                type = PropertyType.fromApi(spec.getString("propertyType")),
                ber = BerRating.fromApi(spec.optStringOrNull("ber")),
                askingPrice = spec.getDouble("askingPrice"),
                address = spec.optStringOrNull("address")
            ),
            loanAmount = json.getDouble("loanAmount"),
            ltv = json.getDouble("ltv") * 100.0, // the API sends a fraction (0.85 = 85%)
            status = LoanStatus.fromApi(json.getString("status")),
            statusHistory = List(history.length()) { i ->
                val change = history.getJSONObject(i)
                StatusChange(
                    status = LoanStatus.fromApi(change.getString("status")),
                    changedById = change.optString("changedById"),
                    changedAt = parseTime(change.getString("changedAt"))
                )
            },
            riskTier = RiskTier.fromApi(json.optStringOrNull("riskTier")),
            decision = decision?.let { d ->
                val conditions = d.optJSONArray("conditions") ?: JSONArray()
                UnderwritingDecision(
                    approved = d.optString("outcome") == "Approved",
                    reason = d.optString("reason"),
                    conditions = List(conditions.length()) { conditions.getString(it) }
                )
            },
            createdAt = parseTime(json.getString("createdAt")),
            brokerId = json.optStringOrNull("brokerId"),
            bankOfficerId = json.optStringOrNull("bankOfficerId"),
            assessmentId = json.optStringOrNull("assessmentId"),
            // Only in the single application's response, not in the list
            approvalChancePercent = json.optJSONObject("latestAssessment")
                ?.optDouble("approvalChancePercent")?.takeIf { it.isFinite() }
        )
    }

    // ---------- Conversations (broker chat) ----------

    /**
     * POST /api/v1/conversations: opens the conversation about an application with its broker
     * (or bank officer). Idempotent: the existing one is returned. 409 = nobody assigned yet.
     */
    suspend fun openConversation(idToken: String, loanApplicationId: String, withOfficer: Boolean): Conversation {
        val body = JSONObject()
            .put("loanApplicationId", loanApplicationId)
            .put("withOfficer", withOfficer)
            .toString().toRequestBody(JSON)
        return call(
            idToken,
            Request.Builder().url("$baseUrl/api/v1/conversations").post(body),
            mapOf(
                404 to "That application could not be found.",
                409 to (if (withOfficer) "No bank officer" else "No broker") + " has been assigned to this application yet."
            )
        ) { conversationFromJson(JSONObject(it)) }
    }

    /** GET /api/v1/conversations: the inbox, most recent first (has the other person's name). */
    suspend fun listConversations(idToken: String): List<Conversation> =
        call(idToken, Request.Builder().url("$baseUrl/api/v1/conversations?limit=100").get()) { text ->
            val items = JSONArray(text)
            List(items.length()) { conversationFromJson(items.getJSONObject(it)) }
        }

    /** GET /api/v1/conversations/{id}/messages: the latest messages, oldest first; marks them read. */
    suspend fun listMessages(idToken: String, conversationId: String): List<ChatMessage> =
        call(
            idToken,
            Request.Builder().url("$baseUrl/api/v1/conversations/$conversationId/messages?limit=100").get(),
            CONVERSATION_MESSAGES
        ) { text ->
            val items = JSONArray(text)
            List(items.length()) { messageFromJson(items.getJSONObject(it)) }
        }

    /** POST /api/v1/conversations/{id}/messages */
    suspend fun sendMessage(idToken: String, conversationId: String, text: String): ChatMessage {
        val body = JSONObject().put("text", text).toString().toRequestBody(JSON)
        return call(
            idToken,
            Request.Builder().url("$baseUrl/api/v1/conversations/$conversationId/messages").post(body),
            CONVERSATION_MESSAGES
        ) { messageFromJson(JSONObject(it)) }
    }

    private fun conversationFromJson(json: JSONObject): Conversation {
        val other = json.optJSONObject("interlocutor")
        return Conversation(
            id = json.getString("id"),
            loanApplicationId = json.getString("loanApplicationId"),
            interlocutorName = other?.optStringOrNull("fullName"),
            interlocutorRole = other?.optStringOrNull("role")
        )
    }

    private fun messageFromJson(json: JSONObject) = ChatMessage(
        id = json.getString("id"),
        text = json.getString("text"),
        fromUser = json.optBoolean("mine"),
        timestamp = parseTime(json.getString("createdAt"))
    )

    // ---------- Support tickets & reviews ----------

    /** POST /api/v1/support-tickets. [loanApplicationId] only for the loan_application category. */
    suspend fun submitSupportTicket(
        idToken: String,
        category: String,
        description: String,
        loanApplicationId: String?
    ): SupportTicketResponse {
        val body = JSONObject()
            .put("category", category)
            .put("description", description)
            .put("loanApplicationId", loanApplicationId ?: JSONObject.NULL)
            .toString().toRequestBody(JSON)
        return call(
            idToken,
            Request.Builder().url("$baseUrl/api/v1/support-tickets").post(body),
            mapOf(404 to "That application could not be found.")
        ) {
            val json = JSONObject(it)
            SupportTicketResponse(
                id = json.getString("supportTicketId"),
                status = json.optString("status", "open"),
                createdAt = parseTime(json.getString("createdAt"))
            )
        }
    }

    /** POST /api/v1/reviews: a 1–5 star rating with an optional comment. */
    suspend fun submitReview(idToken: String, rating: Int, comment: String?): Review {
        val body = JSONObject()
            .put("rating", rating)
            .put("comment", comment ?: JSONObject.NULL)
            .toString().toRequestBody(JSON)
        return call(idToken, Request.Builder().url("$baseUrl/api/v1/reviews").post(body)) {
            val json = JSONObject(it)
            Review(
                id = json.getString("reviewId"),
                rating = json.getInt("rating"),
                comment = json.optStringOrNull("comment"),
                createdAt = parseTime(json.getString("createdAt"))
            )
        }
    }

    // ---------- Payments (Stripe sandbox) ----------

    /**
     * POST /api/v1/payments: starts paying a fee. AL-Core sets the amount and creates a Stripe
     * PaymentIntent; an unpaid payment of the same fee is reused, so retrying never charges twice.
     */
    suspend fun startPayment(idToken: String, loanApplicationId: String, kind: PaymentKind): PaymentCheckout {
        val body = JSONObject()
            .put("loanApplicationId", loanApplicationId)
            .put("feeType", kind.apiValue)
            .toString().toRequestBody(JSON)
        return call(idToken, Request.Builder().url("$baseUrl/api/v1/payments").post(body), PAYMENT_MESSAGES) {
            val json = JSONObject(it)
            val stripe = json.getJSONObject("stripe")
            PaymentCheckout(
                payment = paymentFromJson(json.getJSONObject("payment")),
                publishableKey = stripe.getString("publishableKey"),
                clientSecret = stripe.getString("paymentIntentClientSecret"),
                merchantDisplayName = stripe.optString("merchantDisplayName", "Agentic Lender")
            )
        }
    }

    /** GET /api/v1/payments: the borrower's payments, newest first (every page). */
    suspend fun listPayments(idToken: String): List<PaymentRecord> {
        val all = mutableListOf<PaymentRecord>()
        var page = 1
        while (page <= MAX_PAGES) {
            val url = "$baseUrl/api/v1/payments?page=$page&pageSize=$PAGE_SIZE"
            val json = call(idToken, Request.Builder().url(url).get(), PAYMENT_MESSAGES) { JSONObject(it) }
            val items = json.getJSONArray("items")
            for (i in 0 until items.length()) paymentFromJsonOrNull(items.getJSONObject(i))?.let { all += it }
            if (!json.optBoolean("hasNext")) break
            page++
        }
        return all
    }

    /** GET /api/v1/payments/{id}: polled after the payment sheet closes, until it is no longer pending. */
    suspend fun getPayment(idToken: String, paymentId: String): PaymentRecord =
        call(idToken, Request.Builder().url("$baseUrl/api/v1/payments/$paymentId").get(), PAYMENT_MESSAGES) {
            paymentFromJson(JSONObject(it))
        }

    private fun paymentFromJson(json: JSONObject): PaymentRecord =
        paymentFromJsonOrNull(json) ?: throw JSONException("unknown feeType ${json.optString("feeType")}")

    /** Null for a fee type this version of the app does not know. */
    private fun paymentFromJsonOrNull(json: JSONObject): PaymentRecord? {
        val kind = PaymentKind.fromApi(json.getString("feeType")) ?: return null
        return PaymentRecord(
            id = json.getString("paymentId"),
            loanApplicationId = json.getString("loanApplicationId"),
            kind = kind,
            amountEur = json.getDouble("amount"),
            status = PaymentStatus.fromApi(json.getString("status")),
            cardBrand = json.optStringOrNull("cardBrand"),
            cardLast4 = json.optStringOrNull("cardLast4"),
            receiptUrl = json.optStringOrNull("receiptUrl"),
            failureReason = json.optStringOrNull("failureReason"),
            createdAt = parseTime(json.getString("createdAt")),
            paidAt = json.optStringOrNull("paidAt")?.let(::parseTime)
        )
    }

    /** What AL-Core returns for a new ticket (the rest is what the app sent). */
    data class SupportTicketResponse(val id: String, val status: String, val createdAt: Long)

    // ---------- Valuation (AI model) ----------

    /** POST /api/v1/valuations: the AI model's estimate; with an asking price, how it compares. */
    suspend fun estimateValue(idToken: String, spec: PropertySpec): ValuationResult {
        val body = JSONObject()
            .put("county", spec.county)
            .put("floorAreaM2", spec.sqm)
            .put("bedrooms", spec.bedrooms)
            .put("bathrooms", spec.bathrooms)
            .put("propertyType", spec.type.apiValue)
        spec.ber?.let { body.put("ber", it.name) }
        spec.askingPrice?.takeIf { it > 0 }?.let { body.put("askingPrice", it) }
        return call(
            idToken,
            Request.Builder().url("$baseUrl/api/v1/valuations").post(body.toString().toRequestBody(JSON)),
            VALUATION_MESSAGES
        ) { valuationFromJson(JSONObject(it), spec.sqm) }
    }

    private fun valuationFromJson(json: JSONObject, sqm: Double): ValuationResult {
        val estimate = json.getDouble("estimate")
        val range = json.getJSONObject("range")
        val comparison = json.optJSONObject("comparison")
        val gap = comparison?.getDouble("gapPercent")
        return ValuationResult(
            estimate = estimate,
            low = range.getDouble("low"),
            high = range.getDouble("high"),
            pricePerSqm = if (sqm > 0) estimate / sqm else 0.0,
            verdict = gap?.let { priceVerdict(it, comparison.optBoolean("overvalued")) },
            differencePct = gap,
            disclaimer = json.optStringOrNull("disclaimer") ?: "An estimate from the AI model, not a formal valuation."
        )
    }

    // ---------- Plumbing ----------

    private suspend fun <T> call(
        idToken: String,
        builder: Request.Builder,
        messages: Map<Int, String> = emptyMap(),
        parse: (String) -> T
    ): T = withContext(Dispatchers.IO) {
        val request = builder.header("Authorization", "Bearer $idToken").build()
        try {
            client.newCall(request).execute().use { response ->
                val text = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    throw AlCoreException(response.code, messageFor(response.code, text, messages))
                }
                parse(text)
            }
        } catch (e: IOException) {
            throw AlCoreException(0, "Can't reach the server at $baseUrl. Is AL-Core running?")
        } catch (e: JSONException) {
            throw AlCoreException(-1, "Unexpected response from the server.")
        }
    }

    private fun messageFor(status: Int, body: String, messages: Map<Int, String>): String {
        messages[status]?.let { return it }
        // FastAPI: "detail" is a string for our own errors, a list for validation errors (422)
        val detail = runCatching { JSONObject(body).optString("detail") }.getOrNull()
            ?.takeIf { it.isNotBlank() && !it.startsWith("[") }
        return when (status) {
            401 -> "Your session could not be verified. Please sign in again."
            422 -> detail ?: "Some of the details were not accepted. Please check them and try again."
            429 -> "Too many requests. Please wait a moment."
            else -> detail ?: "Server error ($status). Please try again."
        }
    }

    private companion object {
        val JSON = "application/json".toMediaType()
        const val PAGE_SIZE = 100 // the API's maximum
        const val MAX_PAGES = 10

        val USER_MESSAGES = mapOf(
            404 to "No profile exists for this account yet.",
            409 to "A profile for this account already exists."
        )

        val CONVERSATION_MESSAGES = mapOf(404 to "This conversation could not be found.")

        val VALUATION_MESSAGES = mapOf(
            503 to "The valuation model isn't available right now. Please try again in a moment.",
            502 to "The valuation model isn't available right now. Please try again in a moment."
        )

        val PAYMENT_MESSAGES = mapOf(
            404 to "That application or payment could not be found.",
            409 to "This fee is already paid, or the application is closed.",
            502 to "Stripe could not start the payment. Please try again.",
            503 to "Payments are not set up on the server yet (no Stripe sandbox keys)."
        )

        val defaultClient: OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .build()

        /** ISO-8601 from the API, with or without a zone (no zone = UTC). */
        fun parseTime(value: String): Long =
            runCatching { OffsetDateTime.parse(value).toInstant().toEpochMilli() }
                .recoverCatching { Instant.parse(value).toEpochMilli() }
                .recoverCatching { LocalDateTime.parse(value).toInstant(ZoneOffset.UTC).toEpochMilli() }
                .getOrDefault(0L)
    }
}

internal fun JSONObject.optStringOrNull(key: String): String? =
    if (isNull(key)) null else optString(key).ifBlank { null }
