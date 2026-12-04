package com.bcsccore

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import com.nimbusds.jose.EncryptionMethod
import com.nimbusds.jose.JWEAlgorithm
import com.nimbusds.jose.JWEObject
import com.nimbusds.jose.crypto.RSADecrypter
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.slot
import io.mockk.unmockkStatic
import io.mockk.verify
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.interfaces.RSAPublicKey
import java.util.Base64

/** encryptJWE encrypts to the server key with the quick login algorithms, reporting failures as on iOS. */
@RunWith(RobolectricTestRunner::class)
class BcscCoreModuleEncryptJWETest {
    private val payload = "header.payload.signature"
    private lateinit var promise: Promise
    private lateinit var module: BcscCoreModule

    @Before
    fun setUp() {
        mockkStatic(Arguments::class)
        every { Arguments.createMap() } returns JavaOnlyMap()

        promise = mockk(relaxed = true)
        module = BcscCoreModule(mockk<ReactApplicationContext>(relaxed = true), mockk(relaxed = true))
    }

    @After
    fun tearDown() {
        unmockkStatic(Arguments::class)
    }

    // A real RSA key: KeyFactory rejects toy moduli
    private fun rsaKeyPair(): KeyPair =
        KeyPairGenerator
            .getInstance("RSA")
            .apply { initialize(2048) }
            .generateKeyPair()

    private fun jwkOf(publicKey: RSAPublicKey): JavaOnlyMap {
        val encoder = Base64.getUrlEncoder().withoutPadding()
        return JavaOnlyMap.of(
            "kty",
            "RSA",
            "n",
            encoder.encodeToString(publicKey.modulus.toByteArray()),
            "e",
            encoder.encodeToString(publicKey.publicExponent.toByteArray()),
        )
    }

    private fun captureRejection(code: String): WritableMap {
        val userInfo = slot<WritableMap>()
        verify(exactly = 1) { promise.reject(code, any<String>(), any<Throwable>(), capture(userInfo)) }
        verify(exactly = 0) { promise.resolve(any()) }
        return userInfo.captured
    }

    @Test
    fun `encrypts to the given key with RSA-OAEP-256 and A256GCM`() {
        val keyPair = rsaKeyPair()
        val jwe = slot<String>()

        module.encryptJWE(payload, jwkOf(keyPair.public as RSAPublicKey), promise)

        verify(exactly = 1) { promise.resolve(capture(jwe)) }
        val parsed = JWEObject.parse(jwe.captured)
        assertEquals(JWEAlgorithm.RSA_OAEP_256, parsed.header.algorithm)
        assertEquals(EncryptionMethod.A256GCM, parsed.header.encryptionMethod)
        parsed.decrypt(RSADecrypter(keyPair.private))
        assertEquals(payload, parsed.payload.toString())
    }

    @Test
    fun `rejects an empty payload at validate`() {
        val userInfo = slot<WritableMap>()

        module.encryptJWE("", jwkOf(rsaKeyPair().public as RSAPublicKey), promise)

        verify(exactly = 1) {
            promise.reject("E_INVALID_PARAMETERS", any<String>(), isNull<Throwable>(), capture(userInfo))
        }
        assertEquals("encryptJWE.validate", userInfo.captured.getString("site"))
    }

    @Test
    fun `reports an unusable JWK at parse_jwk`() {
        module.encryptJWE(payload, JavaOnlyMap.of("kty", "EC", "n", "AQAB", "e", "AQAB"), promise)

        assertEquals("encryptJWE.parse_jwk", captureRejection("E_INVALID_JWK").getString("site"))
    }
}
