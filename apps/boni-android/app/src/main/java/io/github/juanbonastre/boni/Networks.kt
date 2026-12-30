package io.github.juanbonastre.boni

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest

/**
 * Whether the phone has any network of its own, and when one comes or goes (task 353). A VPN does not count: it stays up
 * in airplane mode, and what is sent through it then is neither answered nor refused.
 */
object Networks {
    /** True also when the phone does not say: then a request finds out by itself. */
    @Suppress("DEPRECATION") // The list with no callback to wait for: what is needed is how it is at this moment.
    fun any(context: Context): Boolean = try {
        val phone = context.getSystemService(ConnectivityManager::class.java)
        phone.allNetworks.any { n ->
            val has = phone.getNetworkCapabilities(n)
            has != null &&
                has.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                has.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
        }
    } catch (e: RuntimeException) {
        true
    }

    /** `changed` runs, on a thread of the system's, each time one of them comes or goes. */
    fun watch(context: Context, changed: () -> Unit) {
        // A request like this one is of networks that are not a VPN.
        val own = NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build()
        val told = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = changed()

            override fun onLost(network: Network) = changed()
        }
        // The system lets an app have so many: with none, the page finds out as it asks.
        runCatching { context.getSystemService(ConnectivityManager::class.java).registerNetworkCallback(own, told) }
    }
}
