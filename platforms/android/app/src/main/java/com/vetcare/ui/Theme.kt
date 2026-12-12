package com.vetcare.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import com.vetcare.design.VetCareTokens

// Colors come from the generated VetCareTokens (shared/design/tokens.json
// via tools/vetcare-codegen) — never hand-copy hex values here.
private val LightColors = lightColorScheme(
    primary = VetCareTokens.PrimaryLight,
    onPrimary = VetCareTokens.OnPrimaryLight,
    background = VetCareTokens.BackgroundLight,
    surface = VetCareTokens.SurfaceLight,
    onBackground = VetCareTokens.OnSurfaceLight,
    onSurface = VetCareTokens.OnSurfaceLight,
    error = VetCareTokens.ErrorLight,
    outline = VetCareTokens.OutlineLight,
)

private val DarkColors = darkColorScheme(
    primary = VetCareTokens.PrimaryDark,
    onPrimary = VetCareTokens.OnPrimaryDark,
    background = VetCareTokens.BackgroundDark,
    surface = VetCareTokens.SurfaceDark,
    onBackground = VetCareTokens.OnSurfaceDark,
    onSurface = VetCareTokens.OnSurfaceDark,
    error = VetCareTokens.ErrorDark,
    outline = VetCareTokens.OutlineDark,
)

@Composable
fun VetCareTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
        typography = Typography(),
        content = content,
    )
}
