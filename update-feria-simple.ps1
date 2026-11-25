$path = 'admin.html'
$content = Get-Content -Path $path -Raw

$old = @'
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
'@

$new = @'
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Feria<br/>(1.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
'@

if ($content.Contains($old)) {
    $content = $content.Replace($old, $new)
    Set-Content -Path $path -Value $content -NoNewline
    Write-Host 'Feria header updated successfully'
} else {
    Write-Host 'Old feria header not found'
}
