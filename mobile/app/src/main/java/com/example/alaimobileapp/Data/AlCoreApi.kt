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

    /** GET /api/v1/loan-applications/{id} */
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
            createdAt = parseTime(json.getString("createdAt"))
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
