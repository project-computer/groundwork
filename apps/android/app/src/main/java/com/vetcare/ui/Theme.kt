package com.vetcare.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.vetcare.R
import com.vetcare.design.VetCareTokens

// Colors come from the generated VetCareTokens (contracts/design/tokens.json
// via tools/vetcare-codegen) — never hand-copy hex values here.
// Every slot is token-driven (web parity): unspecified Material slots
// would otherwise fall back to the purple-tinted baseline scheme.
private val LightColors = lightColorScheme(
    primary = VetCareTokens.PrimaryLight,
    onPrimary = VetCareTokens.OnPrimaryLight,
    primaryContainer = VetCareTokens.AccentLight,
    onPrimaryContainer = VetCareTokens.AccentForegroundLight,
    secondary = VetCareTokens.SecondaryLight,
    onSecondary = VetCareTokens.OnSecondaryLight,
    secondaryContainer = VetCareTokens.AccentLight,
    onSecondaryContainer = VetCareTokens.AccentForegroundLight,
    tertiary = VetCareTokens.AccentForegroundLight,
    onTertiary = VetCareTokens.OnPrimaryLight,
    tertiaryContainer = VetCareTokens.AccentLight,
    onTertiaryContainer = VetCareTokens.AccentForegroundLight,
    background = VetCareTokens.BackgroundLight,
    onBackground = VetCareTokens.OnSurfaceLight,
    surface = VetCareTokens.SurfaceLight,
    onSurface = VetCareTokens.OnSurfaceLight,
    surfaceVariant = VetCareTokens.MutedLight,
    onSurfaceVariant = VetCareTokens.MutedForegroundLight,
    error = VetCareTokens.ErrorLight,
    onError = VetCareTokens.OnPrimaryLight,
    errorContainer = VetCareTokens.SurfaceLight,
    onErrorContainer = VetCareTokens.ErrorLight,
    outline = VetCareTokens.OutlineLight,
    outlineVariant = VetCareTokens.OutlineLight,
)

private val DarkColors = darkColorScheme(
    primary = VetCareTokens.PrimaryDark,
    onPrimary = VetCareTokens.OnPrimaryDark,
    primaryContainer = VetCareTokens.AccentDark,
    onPrimaryContainer = VetCareTokens.AccentForegroundDark,
    secondary = VetCareTokens.SecondaryDark,
    onSecondary = VetCareTokens.OnSecondaryDark,
    secondaryContainer = VetCareTokens.AccentDark,
    onSecondaryContainer = VetCareTokens.AccentForegroundDark,
    tertiary = VetCareTokens.AccentForegroundDark,
    onTertiary = VetCareTokens.OnPrimaryDark,
    tertiaryContainer = VetCareTokens.AccentDark,
    onTertiaryContainer = VetCareTokens.AccentForegroundDark,
    background = VetCareTokens.BackgroundDark,
    onBackground = VetCareTokens.OnSurfaceDark,
    surface = VetCareTokens.SurfaceDark,
    onSurface = VetCareTokens.OnSurfaceDark,
    surfaceVariant = VetCareTokens.MutedDark,
    onSurfaceVariant = VetCareTokens.MutedForegroundDark,
    error = VetCareTokens.ErrorDark,
    onError = VetCareTokens.OnPrimaryDark,
    errorContainer = VetCareTokens.SurfaceDark,
    onErrorContainer = VetCareTokens.ErrorDark,
    outline = VetCareTokens.OutlineDark,
    outlineVariant = VetCareTokens.OutlineDark,
)

// LINE Seed Sans TH (bundled TTFs from contracts/design/fonts via codegen):
// Regular carries 400/500, Bold carries 600/700 — matching the web fonts.
private val LineSeed = FontFamily(
    Font(R.font.line_seed_regular, FontWeight.Normal),
    Font(R.font.line_seed_regular, FontWeight.Medium),
    Font(R.font.line_seed_bold, FontWeight.SemiBold),
    Font(R.font.line_seed_bold, FontWeight.Bold),
)

private fun vetCareTypography(): Typography {
    val base = Typography()
    fun withFamily(style: androidx.compose.ui.text.TextStyle) = style.copy(fontFamily = LineSeed)
    return Typography(
        displayLarge = withFamily(base.displayLarge),
        displayMedium = withFamily(base.displayMedium),
        displaySmall = withFamily(base.displaySmall),
        headlineLarge = withFamily(base.headlineLarge),
        headlineMedium = withFamily(base.headlineMedium),
        headlineSmall = withFamily(base.headlineSmall),
        titleLarge = withFamily(base.titleLarge),
        titleMedium = withFamily(base.titleMedium),
        titleSmall = withFamily(base.titleSmall),
        bodyLarge = withFamily(base.bodyLarge),
        bodyMedium = withFamily(base.bodyMedium),
        bodySmall = withFamily(base.bodySmall),
        labelLarge = withFamily(base.labelLarge),
        labelMedium = withFamily(base.labelMedium),
        labelSmall = withFamily(base.labelSmall),
    )
}

// Web radius scale (tokens.json --radius 0.25rem, softened for touch):
// small controls 6dp, cards 8dp.
private val VetCareShapes = Shapes(
    extraSmall = RoundedCornerShape(4.dp),
    small = RoundedCornerShape(6.dp),
    medium = RoundedCornerShape(8.dp),
    large = RoundedCornerShape(12.dp),
    extraLarge = RoundedCornerShape(16.dp),
)

@Composable
fun VetCareTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) DarkColors else LightColors,
        typography = vetCareTypography(),
        shapes = VetCareShapes,
        content = content,
    )
}
