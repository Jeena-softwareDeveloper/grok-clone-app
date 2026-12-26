package com.rakazo.mailinbox

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RakazoMailInboxModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RakazoMailInbox")

    Function("openInbox") {
      val context = appContext.currentActivity ?: appContext.reactContext ?: return@Function false
      fun launch(intent: Intent): Boolean {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return runCatching { context.startActivity(intent) }.isSuccess
      }
      // Open Gmail's inbox first. The generic mail intent is the fallback for other mail apps.
      val gmail = context.packageManager.getLaunchIntentForPackage("com.google.android.gm")
      if (gmail != null && launch(gmail)) return@Function true
      launch(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_EMAIL))
    }
  }
}
