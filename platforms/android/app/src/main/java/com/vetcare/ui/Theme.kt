package com.vetcare.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Canonical tokens: shared/design/tokens.json (ADR-0034). Keep in step.
private val LightColors = lightColorScheme(
    primary = Color(0xFF55785A),
    onPrimary = Color(0xFFFFFFFF),
    background = Color(0xFFF7F8F7),
    surface = Color(0xFFFFFFFF),
    onBackground = Color(0xFF26332B),
    onSurface = Color(0xFF26332B),
    error = Color(0xFFA84A4A),
    outline = Color(0xFFE5E9E5),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF55785A),
    onPrimary = Color(0xFFFFFFFF),
    background = Color(0xFF101310),
    surface = Color(0xFF171C18),
    onBackground = Color(0xFFEEF3EE),
    onSurface = Color(0xFFEEF3EE),
    error = Color(0xFFCE8080),
    outline = Color(0xFF2A332C),
)

@Composable
fun VetCareTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
        typography = Typography(),
        content = content,
    )
}
