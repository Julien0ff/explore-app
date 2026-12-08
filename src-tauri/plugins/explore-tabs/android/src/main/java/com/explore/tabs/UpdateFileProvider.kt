package com.explore.tabs

import androidx.core.content.FileProvider

/** Partage de l'APK de mise à jour avec l'installeur d'Android (distinct du FileProvider de Tauri). */
class UpdateFileProvider : FileProvider()
