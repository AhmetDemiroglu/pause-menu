namespace GGHub.Core.Enums
{
    /// <summary>
    /// AI hesaplarin bir kanalda (mesaj ya da yanit) kullaniciya ne zaman yazabilecegi. Yalnizca
    /// etkilesim ACIKKEN anlamli: AiInteractionRules kapisi her zaman once calisir, bu ayar onu daraltir.
    ///
    /// Anytime      : bot kendiliginden de yazabilir
    /// OnlyWhenIStart: bot yalnizca kullanici ona yazinca / onu etiketleyince karsilik verir
    /// Off          : bot bu kanalda hic yazmaz
    /// </summary>
    public enum AiInteractionLevel
    {
        Anytime = 0,
        OnlyWhenIStart = 1,
        Off = 2
    }
}
