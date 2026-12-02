package com.bcsccore.keypair.repos.key

import com.bcsccore.keypair.core.interfaces.KeyPairInfoSource
import com.bcsccore.keypair.core.models.BcscKeyPair
import com.bcsccore.keypair.core.models.KeyPairInfo
import com.nimbusds.jose.JWSAlgorithm
import com.nimbusds.jose.JWSObject
import com.nimbusds.jose.crypto.RSASSAVerifier
import io.mockk.mockk
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.security.KeyPairGenerator
import java.security.interfaces.RSAPublicKey
import java.util.Base64

/** [BcscKeyPairRepo.signAndSerializePayload] signs exactly the text it is given, with the same header as claims sets. */
@RunWith(RobolectricTestRunner::class)
class BcscKeyPairRepoSignPayloadTest {
    @Test
    fun `signs the payload byte for byte with RS512 and the alias as kid`() {
        val rsa =
            KeyPairGenerator
                .getInstance("RSA")
                .apply { initialize(2048) }
                .generateKeyPair()
        val repo = BcscKeyPairRepo(mockk<KeyPairInfoSource>(relaxed = true))
        // Key order, an unescaped slash and non-ASCII text all survive, because the text is never re-serialized
        val payload = """{"iat":1764590123,"aud":"https://example.com/device/","device_name":"Alex’s Pixel"}"""

        val jws = repo.signAndSerializePayload(payload, BcscKeyPair(rsa, KeyPairInfo("rsa3", 0L)))

        val parsed = JWSObject.parse(jws)
        assertEquals(JWSAlgorithm.RS512, parsed.header.algorithm)
        assertEquals("rsa3", parsed.header.keyID)
        assertArrayEquals(payload.toByteArray(Charsets.UTF_8), Base64.getUrlDecoder().decode(jws.split(".")[1]))
        assertTrue(parsed.verify(RSASSAVerifier(rsa.public as RSAPublicKey)))
    }
}
