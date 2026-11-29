namespace GGHub.Core.Enums
{
    /// <summary>Sayisal degerler veritabaninda saklanir; SONA eklenir.</summary>
    public enum PostVideoStatus
    {
        /// <summary>Yukleme adresi verildi, dosya henuz dogrulanmadi.</summary>
        Pending = 0,
        /// <summary>Dosya dogrulandi ve kalici yerine tasindi, gonderi bekliyor.</summary>
        Ready = 1,
        /// <summary>Bir gonderiye bagli. PostId null ise gonderi silinmistir, dosya silinmeyi bekler.</summary>
        Attached = 2,
        /// <summary>Dosya R2'den silindi. Satir gunluk kota hesabi icin kalir.</summary>
        Deleted = 3,
    }
}
