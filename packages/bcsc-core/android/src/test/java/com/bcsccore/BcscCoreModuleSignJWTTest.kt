package com.bcsccore

import com.bcsccore.keypair.core.exceptions.AlertKey
import com.bcsccore.keypair.core.exceptions.BcscException
import com.bcsccore.keypair.core.interfaces.BcscKeyPairSource
import com.bcsccore.keypair.core.models.BcscKeyPair
import com.bcsccore.keypair.core.models.KeyPairInfo
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.WritableMap
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkStatic
import io.mockk.slot
import io.mockk.unmockkStatic
import io.mockk.verify
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** signJWT signs the payload it is given, reporting each failing stage at its own site, as on iOS. */
@RunWith(RobolectricTestRunner::class)
class BcscCoreModuleSignJWTTest {
    private val payload = """{"iss":"client","iat":1764590123}"""
    private lateinit var keyPairSource: BcscKeyPairSource
    private lateinit var promise: Promise
    private lateinit var module: BcscCoreModule

    @Before
    fun setUp() {
        mockkStatic(Arguments::class)
        every { Arguments.createMap() } returns JavaOnlyMap()

        keyPairSource = mockk(relaxed = true)
        every { keyPairSource.getAllBcscKeyPairInfos() } returns listOf(mockk<KeyPairInfo>(), mockk<KeyPairInfo>())
        promise = mockk(relaxed = true)
        module = BcscCoreModule(mockk<ReactApplicationContext>(relaxed = true), keyPairSource)
    }

    @After
    fun tearDown() {
        unmockkStatic(Arguments::class)
    }

    private fun signAndCaptureRejection(
        code: String,
        message: String,
    ): Pair<Throwable, WritableMap> {
        val error = slot<Throwable>()
        val userInfo = slot<WritableMap>()
        module.signJWT(payload, promise)
        verify(exactly = 1) { promise.reject(code, message, capture(error), capture(userInfo)) }
        verify(exactly = 0) { promise.resolve(any()) }
        return error.captured to userInfo.captured
    }

    @Test
    fun `signs the payload as given, with the key loaded at get_key`() {
        val keyPair = mockk<BcscKeyPair>()
        every { keyPairSource.getCurrentBcscKeyPair() } returns keyPair
        every { keyPairSource.signAndSerializePayload(payload, keyPair) } returns "header.payload.signature"

        module.signJWT(payload, promise)

        verify(exactly = 1) { promise.resolve("header.payload.signature") }
        verify(exactly = 1) { keyPairSource.getCurrentBcscKeyPair() }
    }

    @Test
    fun `rejects an empty payload at validate without touching the keystore`() {
        val userInfo = slot<WritableMap>()

        module.signJWT("", promise)

        verify(exactly = 1) {
            promise.reject("E_INVALID_PARAMETERS", any<String>(), isNull<Throwable>(), capture(userInfo))
        }
        assertEquals("signJWT.validate", userInfo.captured.getString("site"))
        verify(exactly = 0) { keyPairSource.getCurrentBcscKeyPair() }
    }

    @Test
    fun `reports a key failure at get_key with its alert key and key count`() {
        val keyError = BcscException(AlertKey.GENERAL, "keystore path /data/secret")
        every { keyPairSource.getCurrentBcscKeyPair() } throws keyError

        val (error, userInfo) =
            signAndCaptureRejection("E_KEYPAIR_RETRIEVAL_FAILED", "Failed to retrieve the signing key pair.")

        assertEquals(keyError, error)
        assertEquals("signJWT.get_key", userInfo.getString("site"))
        assertEquals("GENERAL", userInfo.getString("alertKey"))
        assertEquals(2, userInfo.getInt("keyCount"))
        assertFalse(userInfo.toHashMap().values.any { it.toString().contains("/data/secret") })
        verify(exactly = 0) { keyPairSource.signAndSerializePayload(any(), any()) }
    }

    @Test
    fun `reports a signing failure at sign`() {
        val keyPair = mockk<BcscKeyPair>()
        every { keyPairSource.getCurrentBcscKeyPair() } returns keyPair
        every { keyPairSource.signAndSerializePayload(any(), keyPair) } throws
            BcscException(AlertKey.ERR_207_UNABLE_TO_SIGN_CLAIMS_SET, "signature failed")

        val (_, userInfo) = signAndCaptureRejection("E_JWT_SIGN_FAILED", "Failed to sign or serialize the JWT.")

        assertEquals("signJWT.sign", userInfo.getString("site"))
        assertEquals("ERR_207_UNABLE_TO_SIGN_CLAIMS_SET", userInfo.getString("alertKey"))
    }
}
