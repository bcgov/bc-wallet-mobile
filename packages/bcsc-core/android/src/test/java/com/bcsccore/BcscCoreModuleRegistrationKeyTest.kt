package com.bcsccore

import android.content.ContentResolver
import android.content.Context
import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import com.bcsccore.keypair.core.exceptions.AlertKey
import com.bcsccore.keypair.core.exceptions.BcscException
import com.bcsccore.keypair.core.exceptions.KeyAlreadyExistsException
import com.bcsccore.keypair.core.exceptions.KeyNotFoundException
import com.bcsccore.keypair.core.exceptions.KeypairGenerationException
import com.bcsccore.keypair.core.interfaces.BcscKeyPairSource
import com.bcsccore.keypair.core.interfaces.KeyPairInfoSource
import com.bcsccore.keypair.core.models.BcscKeyPair
import com.bcsccore.keypair.core.models.KeyPairInfo
import com.bcsccore.keypair.repos.key.BcscKeyPairRepo
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.nimbusds.jose.jwk.OctetSequenceKey
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.slot
import io.mockk.unmockkStatic
import io.mockk.verify
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.security.KeyPairGenerator
import java.security.interfaces.RSAPublicKey
import java.util.Base64

/** getRegistrationKey resolves the key the registration body has always carried, with the same codes on failure. */
@RunWith(RobolectricTestRunner::class)
class BcscCoreModuleRegistrationKeyTest {
    companion object {
        private val rsa =
            KeyPairGenerator
                .getInstance("RSA")
                .apply { initialize(2048) }
                .generateKeyPair()
    }

    private lateinit var resolver: ContentResolver
    private lateinit var keyPairSource: BcscKeyPairSource
    private lateinit var module: BcscCoreModule

    @Before
    fun setUp() {
        mockkStatic(Arguments::class)
        every { Arguments.createMap() } returns JavaOnlyMap()

        keyPairSource = mockk(relaxed = true)
        every { keyPairSource.getCurrentBcscKeyPair() } returns BcscKeyPair(rsa, KeyPairInfo("rsa3", 1764590123000L))
        // The production conversion, which needs no keystore
        every { keyPairSource.convertBcscKeyPairToJWK(any()) } answers {
            BcscKeyPairRepo(mockk<KeyPairInfoSource>(relaxed = true)).convertBcscKeyPairToJWK(firstArg())
        }
        every { keyPairSource.getAllBcscKeyPairInfos() } returns listOf(mockk<KeyPairInfo>(), mockk<KeyPairInfo>())

        resolver = ApplicationProvider.getApplicationContext<Context>().contentResolver
        // Without an ANDROID_ID every read makes a new random device ID
        Settings.Secure.putString(resolver, Settings.Secure.ANDROID_ID, "android-id")
        val context = mockk<ReactApplicationContext>(relaxed = true)
        every { context.contentResolver } returns resolver
        module = BcscCoreModule(context, keyPairSource)
    }

    @After
    fun tearDown() {
        unmockkStatic(Arguments::class)
    }

    private fun resolved(call: (Promise) -> Unit): Any? {
        val promise = mockk<Promise>(relaxed = true)
        val value = slot<Any>()
        call(promise)
        verify(exactly = 1) { promise.resolve(capture(value)) }
        return value.captured
    }

    private fun registrationKey() = resolved { module.getRegistrationKey(it) } as JavaOnlyMap

    private fun JSONObject.toMap(): Map<String, Any?> = keys().asSequence().associateWith { get(it) }

    private fun decodeSegment(segment: String) = JSONObject(String(Base64.getUrlDecoder().decode(segment)))

    @Test
    fun `resolves the newest key's alias and its components as unpadded base64url`() {
        val key = registrationKey()

        assertEquals("rsa3", key.getString("id"))
        assertEquals("AQAB", key.getString("e"))
        val n = key.getString("n")!!
        // The unsigned modulus: no DER sign byte, unlike iOS
        val modulus =
            (rsa.public as RSAPublicKey)
                .modulus
                .toByteArray()
                .dropWhile { it == 0.toByte() }
                .toByteArray()
        assertArrayEquals(modulus, Base64.getUrlDecoder().decode(n))
        assertFalse(n.any { it == '=' || it == '+' || it == '/' })
        verify(exactly = 1) { keyPairSource.getCurrentBcscKeyPair() }
    }

    @Test
    fun `the deprecated native body is getDeviceInfo's values and this key, in the shape TypeScript builds`() {
        val body =
            JSONObject(
                resolved {
                    module.getDynamicClientRegistrationBody("fcm-token", null, "attestation", null, it)
                } as String,
            )
        val device = resolved { module.getDeviceInfo(it) } as JavaOnlyMap
        val key = registrationKey()

        assertEquals(device.getString("deviceName"), body.getString("client_name"))
        assertEquals("http://localhost:8080/", body.getJSONArray("redirect_uris").getString(0))
        assertEquals("authorization_code", body.getJSONArray("grant_types").getString(0))
        assertEquals("private_key_jwt", body.getString("token_endpoint_auth_method"))
        assertEquals("native", body.getString("application_type"))
        assertEquals(
            mapOf(
                "kty" to "RSA",
                "e" to key.getString("e"),
                "n" to key.getString("n"),
                "kid" to key.getString("id"),
                "alg" to "RS512",
            ),
            body
                .getJSONObject("jwks")
                .getJSONArray("keys")
                .getJSONObject(0)
                .toMap(),
        )

        val (header, claims, signature) = body.getString("device_info").split(".")
        assertEquals(mapOf("alg" to "none", "typ" to "JWT"), decodeSegment(header).toMap())
        assertEquals(
            mapOf(
                "system_name" to device.getString("systemName"),
                "system_version" to device.getString("systemVersion"),
                "device_name" to device.getString("deviceName"),
                "device_id" to device.getString("deviceId"),
                "device_model" to device.getString("deviceModel"),
                "device_token" to "",
                "fcm_device_token" to "fcm-token",
                "mobile_id_version" to device.getString("appVersion"),
                "mobile_id_build" to device.getString("appBuild"),
                "app_set_id" to device.getString("appSetId"),
                "has_other_accounts" to false,
                "attestation" to "attestation",
            ),
            decodeSegment(claims).toMap(),
        )
        assertEquals("", signature)
    }

    @Test
    fun `rejects key failures at get_key with the codes registration has always used`() {
        listOf(
            KeyAlreadyExistsException("alias rsa3 exists") to "E_120_KEYCHAIN_KEY_EXISTS_ERROR",
            KeyNotFoundException("alias rsa3 missing") to "E_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR",
            KeypairGenerationException("alias rsa3 not generated") to "E_120_KEYCHAIN_KEY_GENERATION_ERROR",
            BcscException(AlertKey.GENERAL, "alias rsa3 failed") to "E_BCSC_DCR_ERROR",
            IllegalStateException("alias rsa3 broke") to "E_DCR_ERROR",
        ).forEach { (keyError, code) ->
            every { keyPairSource.getCurrentBcscKeyPair() } throws keyError
            val promise = mockk<Promise>(relaxed = true)
            val userInfo = slot<WritableMap>()

            module.getRegistrationKey(promise)

            verify(exactly = 1) {
                promise.reject(code, "Failed to get or generate the registration key.", keyError, capture(userInfo))
            }
            verify(exactly = 0) { promise.resolve(any()) }
            assertEquals("getRegistrationKey.get_key", userInfo.captured.getString("site"))
            assertEquals(2, userInfo.captured.getInt("keyCount"))
            assertFalse(
                userInfo.captured
                    .toHashMap()
                    .values
                    .any { it.toString().contains("rsa3") },
            )
        }
    }

    @Test
    fun `rejects a key that is not RSA at export_key`() {
        every { keyPairSource.convertBcscKeyPairToJWK(any()) } returns OctetSequenceKey.Builder(ByteArray(32)).build()
        val promise = mockk<Promise>(relaxed = true)
        val userInfo = slot<WritableMap>()

        module.getRegistrationKey(promise)

        verify(exactly = 1) {
            promise.reject(
                "E_DCR_ERROR",
                "Failed to read the registration key's RSA components.",
                ofType<ClassCastException>(),
                capture(userInfo),
            )
        }
        assertEquals("getRegistrationKey.export_key", userInfo.captured.getString("site"))
    }
}
