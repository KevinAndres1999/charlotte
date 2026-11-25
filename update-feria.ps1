function Replace-String {
    param(
        [string]$Path,
        [string]$Old,
        [string]$New
    )
    $content = Get-Content -Path $Path -Raw
    if ($content.Contains($Old)) {
        $content = $content.Replace($Old, $New)
        Set-Content -Path $Path -Value $content -NoNewline
        Write-Host "Replacement successful"
    } else {
        Write-Host "Old string not found"
    }
}

$oldHeader = @'
                                    <tr>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                    </tr>
'@

$newHeader = @'
                                    <tr>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Feria<br/>(1.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Feria<br/>(1.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Feria<br/>(1.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Act.<br/>(0.5)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Eval.<br/>(2.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Prác.<br/>(8.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Feria<br/>(1.0)</th>
                                        <th style="padding: 0.5rem; text-align: center; font-weight: 500; color: #1e3a8a; font-size: 0.8rem;">Total</th>
                                    </tr>
'@

Replace-String -Path "admin.html" -Old $oldHeader -New $newHeader
