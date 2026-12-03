package com.bcsccore

import android.content.ContentResolver
import android.content.Context
import android.os.Build
import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.JavaOnlyMap
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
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

/** getDeviceInfo reads the values the native token builders put in device claims, under the names TS expects. */
@RunWith(RobolectricTestRunner::class)
class BcscCoreModuleDeviceInfoTest {
    private lateinit var resolver: ContentResolver
    private lateinit var module: BcscCoreModule

    @Before
    fun setUp() {
        mockkStatic(Arguments::class)
        every { Arguments.createMap() } returns JavaOnlyMap()

        resolver = ApplicationProvider.getApplicationContext<Context>().contentResolver
        val context = mockk<ReactApplicationContext>(relaxed = true)
        every { context.contentResolver } returns resolver
        module = BcscCoreModule(context, mockk(relaxed = true))
    }

    @After
    fun tearDown() {
        unmockkStatic(Arguments::class)
    }

    private fun deviceInfo(): JavaOnlyMap {
        val promise = mockk<Promise>(relaxed = true)
        val info = slot<JavaOnlyMap>()
        module.getDeviceInfo(promise)
        verify(exactly = 1) { promise.resolve(capture(info)) }
        return info.captured
    }

    @Test
    fun `resolves every field under the names TS reads`() {
        assertEquals(
            setOf(
                "systemName",
                "systemVersion",
                "deviceName",
                "deviceId",
                "deviceModel",
                "appVersion",
                "appBuild",
                "appSetId",
            ),
            deviceInfo().toHashMap().keys,
        )
    }

    @Test
    fun `reports Android, the OS release and the model`() {
        val info = deviceInfo()

        assertEquals("Android", info.getString("systemName"))
        assertEquals(Build.VERSION.RELEASE, info.getString("systemVersion"))
        assertEquals(Build.MODEL, info.getString("deviceModel"))
    }

    @Test
    fun `reads the same device ID as getDeviceId`() {
        Settings.Secure.putString(resolver, Settings.Secure.ANDROID_ID, "android-id")
        val promise = mockk<Promise>(relaxed = true)

        module.getDeviceId(promise)

        verify(exactly = 1) { promise.resolve("android-id") }
        assertEquals("android-id", deviceInfo().getString("deviceId"))
    }

    @Test
    fun `reads the device name setting, falling back to the model`() {
        assertEquals(Build.MODEL, deviceInfo().getString("deviceName"))

        Settings.Global.putString(resolver, Settings.Global.DEVICE_NAME, "Shared Pixel")

        assertEquals("Shared Pixel", deviceInfo().getString("deviceName"))
    }
}
