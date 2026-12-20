package com.example.alaimobileapp.LoginRegister

import android.content.Context
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import kotlinx.coroutines.CancellationException

/**
 * Asks Android (Credential Manager) for a Google account and returns its ID token, which Firebase
 * turns into a sign-in (see AuthViewRepository.signInWithGoogle).
 *
 * Needs, in Firebase Console: Google enabled under Authentication -> Sign-in method, and this
 * computer's debug SHA-1 under Project settings -> Your apps -> Android app; then a fresh
 * google-services.json in mobile/app/. The device must have a Google account.
 */
object GoogleSignIn {

    /** The user closed the account picker: not an error, nothing to show. */
    class Cancelled : Exception("Google sign-in was cancelled.")

    /**
     * The OAuth web client ID, from google-services.json. Looked up by name so the app still builds
     * for teammates without that file; null when it is missing.
     */
    fun webClientId(context: Context): String? {
        @Suppress("DiscouragedApi")
        val id = context.resources.getIdentifier("default_web_client_id", "string", context.packageName)
        return if (id == 0) null else context.getString(id).takeIf { it.isNotBlank() }
    }

    /** [context] must be an Activity: the account picker is shown over it. */
    suspend fun idToken(context: Context): Result<String> {
        val clientId = webClientId(context)
            ?: return Result.failure(
                Exception("Google sign-in isn't set up in this build (google-services.json is missing).")
            )
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(GetSignInWithGoogleOption.Builder(clientId).build())
            .build()
        return try {
            val credential = CredentialManager.create(context).getCredential(context, request).credential
            if (credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
                Result.success(GoogleIdTokenCredential.createFrom(credential.data).idToken)
            } else {
                Result.failure(Exception("Google returned an unexpected sign-in type. Please try again."))
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: GetCredentialCancellationException) {
            Result.failure(Cancelled())
        } catch (_: NoCredentialException) {
            Result.failure(Exception("No Google account found on this device. Add one in Settings, then try again."))
        } catch (_: GoogleIdTokenParsingException) {
            Result.failure(Exception("Google sign-in failed. Please try again."))
        } catch (e: GetCredentialException) {
            Result.failure(Exception(e.errorMessage?.toString()?.takeIf { it.isNotBlank() } ?: "Google sign-in failed. Please try again."))
        }
    }
}
