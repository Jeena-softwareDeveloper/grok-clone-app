package com.rakazo.mailinbox

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RakazoMailInboxModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("RakazoMailInbox")

    Function("openInbox") {
      val context = appContext.reactContext ?: return@Function false
      val inbox =
        Intent(Intent.ACTION_MAIN)
          .addCategory(Intent.CATEGORY_APP_EMAIL)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (inbox.resolveActivity(context.packageManager) != null) {
        return@Function runCatching { context.startActivity(inbox) }.isSuccess
      }
      val gmail =
        context.packageManager.getLaunchIntentForPackage("com.google.android.gm")
          ?: return@Function false
      gmail.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      runCatching { context.startActivity(gmail) }.isSuccess
    }
  }
}
